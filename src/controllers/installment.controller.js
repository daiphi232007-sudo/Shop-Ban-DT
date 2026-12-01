// ============================================================
//  src/controllers/installment.controller.js
//  Quản lý đơn yêu cầu mua trả góp (Mongoose MongoDB)
// ============================================================

import mongoose from 'mongoose';
import Installment from '../models/installment.model.js';
import Product from '../models/product.model.js';
import Order from '../models/order.model.js';
import UserNotification from '../models/notification.model.js';
import { buildInstallmentContract } from '../utils/contract.util.js';
import {
    sanitizeString,
    isValidVNPhone,
    normalizePhone,
    isValidIdCard,
    isValidFullName
} from '../utils/validator.js';

const is24Hex = (val) => typeof val === 'string' && /^[0-9a-fA-F]{24}$/.test(val);

const getInstallmentQuery = (id) => {
    const numId = Number(id);
    const conds = [];
    if (!isNaN(numId) && numId > 0) {
        conds.push({ id: numId });
    }
    if (is24Hex(String(id))) {
        conds.push({ _id: id });
    }
    return conds.length > 0 ? (conds.length === 1 ? conds[0] : { $or: conds }) : { id: -1 };
};

const getOrderQuery = (id) => {
    const numId = Number(id);
    const conds = [];
    if (!isNaN(numId) && numId > 0) {
        conds.push({ id: numId }, { order_id: numId });
    }
    if (is24Hex(String(id))) {
        conds.push({ _id: id });
    }
    return conds.length > 0 ? { $or: conds } : { id: -1 };
};

// -----------------------------------------------------------
//  createInstallmentController
//  Xử lý: POST /api/installments (Khách hàng gửi yêu cầu trả góp)
// -----------------------------------------------------------
export const createInstallmentController = async (req, res) => {
    try {
        const errors = {};

        // 1. Trích xuất đúng payload và sanitize
        const rawBody = req.body || {};
        const rawProductId    = rawBody.product_id;
        const customer_name   = sanitizeString(rawBody.customer_name, 100);
        const rawPhone        = typeof rawBody.phone === 'string' ? rawBody.phone.trim() : '';
        const phone           = normalizePhone(rawPhone);
        const id_card         = typeof rawBody.id_card === 'string' ? sanitizeString(rawBody.id_card, 20) : '';
        const address         = sanitizeString(rawBody.address, 200);
        const method          = rawBody.method === 'credit_card' ? 'credit_card' : 'finance';
        const term_months     = parseInt(rawBody.term_months, 10);
        const prepaid_percent = parseFloat(rawBody.prepaid_percent) || 0;

        // 2. Validate lớp Back-end
        if (!rawProductId) {
            errors.product_id = 'Mã sản phẩm không hợp lệ hoặc bị thiếu.';
        }

        if (!customer_name) {
            errors.customer_name = 'Họ và tên người đăng ký không được để trống.';
        } else if (!isValidFullName(customer_name)) {
            errors.customer_name = 'Họ và tên không hợp lệ (cần tối thiểu 2 từ, chỉ chứa chữ cái tiếng Việt).';
        }

        if (!rawPhone) {
            errors.phone = 'Số điện thoại không được để trống.';
        } else if (!isValidVNPhone(rawPhone)) {
            errors.phone = 'Số điện thoại không đúng định dạng di động Việt Nam (gồm 10 số, ví dụ: 0901234567).';
        }

        if (method === 'finance') {
            if (!id_card) {
                errors.id_card = 'Hình thức trả góp qua công ty tài chính bắt buộc phải có số CCCD/CMND.';
            } else if (!isValidIdCard(id_card)) {
                errors.id_card = 'Số Căn cước công dân phải gồm đúng 12 chữ số (hoặc 9 số với CMND cũ).';
            }
        }

        const validTerms = [3, 6, 9, 12];
        if (!term_months || !validTerms.includes(term_months)) {
            errors.term_months = `Kỳ hạn trả góp không hợp lệ. Chỉ chấp nhận các mốc: ${validTerms.join(', ')} tháng.`;
        }

        const validPercents = [0, 20, 30, 50];
        if (!validPercents.includes(prepaid_percent)) {
            errors.prepaid_percent = `Tỷ lệ trả trước không hợp lệ. Chỉ chấp nhận các mức: ${validPercents.join('%, ')}%.`;
        }

        if (Object.keys(errors).length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Dữ liệu hồ sơ trả góp không hợp lệ. Vui lòng kiểm tra và sửa lại các trường bị lỗi.',
                errors,
            });
        }

        // 4. Lấy thông tin sản phẩm trong MongoDB
        let pQuery = { id: Number(rawProductId) || -1 };
        if (mongoose.Types.ObjectId.isValid(rawProductId)) {
            pQuery = { $or: [{ _id: rawProductId }, { id: Number(rawProductId) || -1 }] };
        }

        const product = await Product.findOne(pQuery);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: 'Sản phẩm bạn chọn mua trả góp không tồn tại trên hệ thống.',
                errors: { product_id: 'Sản phẩm không tồn tại.' }
            });
        }

        const realPrice = parseFloat(product.price);
        const prepaid_amount = Math.round(realPrice * (prepaid_percent / 100));
        const pGoc = Math.max(0, realPrice - prepaid_amount);

        const isZeroInterest = (method === 'credit_card' || rawBody.package_type === 'zero');
        const monthlyRate = isZeroInterest ? 0 : 0.0149;

        const totalInterest = Math.round(pGoc * monthlyRate * term_months);
        const total_payment = pGoc + totalInterest;
        const monthly_payment = term_months > 0 ? Math.round(total_payment / term_months) : 0;

        const userId = req.user ? req.user.id : null;

        // Sinh bản Hợp đồng Trả góp điện tử
        const contract = buildInstallmentContract({
            orderId: null,
            customer: {
                customer_name,
                phone,
                id_card,
                id_card_date: rawBody.id_card_date || '15/08/2022',
                id_card_place: rawBody.id_card_place || 'Cục Cảnh sát QLHC về TTXH',
                birth_date: rawBody.birth_date || '1998-01-01',
                monthly_income: rawBody.monthly_income || '15,000,000 đ',
                address: address || 'Tại cửa hàng PhiShop',
                email: (req.user && req.user.email) ? req.user.email : ''
            },
            items: [{
                product_id: product.id || product._id.toString(),
                product_name: product.name,
                brand: product.brand,
                quantity: 1,
                price: realPrice
            }],
            plan: {
                method,
                provider: rawBody.provider || '',
                term_months,
                prepaid_percent,
                package_type: rawBody.package_type || 'zero'
            },
            totalAmount: realPrice
        });

        const count = await Installment.countDocuments();
        const newId = count + 1;

        const doc = await Installment.create({
            id: newId,
            user_id: userId,
            product_id: product.id || product._id.toString(),
            product_name: product.name,
            product_price: realPrice,
            product_image: product.image_url || '',
            product_brand: product.brand || '',
            customer_name,
            phone,
            id_card: id_card || null,
            address: address || null,
            method,
            term_months,
            prepaid_percent,
            prepaid_amount,
            monthly_payment,
            total_payment,
            status: 'pending',
            admin_notes: `Hợp đồng #${contract.contract_number || newId}`,
            contract_number: contract.contract_number,
            contract_data: contract,
        });

        const newRecord = doc.toObject();
        newRecord.id = newRecord.id || newRecord._id.toString();

        return res.status(201).json({
            success: true,
            message: 'Đăng ký hồ sơ mua trả góp thành công! Hợp đồng trả góp đã được tạo tự động.',
            data: {
                id: newRecord.id,
                application_code: `TG${newRecord.id}`,
                contract_number: contract.contract_number,
                customer_name: newRecord.customer_name,
                phone: newRecord.phone,
                product_id: newRecord.product_id,
                product_name: product.name,
                method: newRecord.method,
                term_months: newRecord.term_months,
                prepaid_amount: parseFloat(newRecord.prepaid_amount),
                monthly_payment: parseFloat(newRecord.monthly_payment),
                total_payment: parseFloat(newRecord.total_payment),
                status: newRecord.status,
                contract_data: contract,
                contract: contract,
                created_at: newRecord.created_at
            },
        });
    } catch (err) {
        console.error('❌ Lỗi createInstallmentController:', err);
        return res.status(500).json({
            success: false,
            message: 'Đã xảy ra lỗi phía máy chủ khi lưu hồ sơ trả góp. Vui lòng thử lại sau.'
        });
    }
};

// -----------------------------------------------------------
//  Helper đảm bảo luôn có bản hợp đồng điện tử hợp lệ
// -----------------------------------------------------------
export const ensureContractData = (item, orderDoc = null) => {
    if (!item) return item;
    if (item.contract_data && Object.keys(item.contract_data).length > 0) {
        item.contract = item.contract_data;
        item.contract_number = item.contract_number || item.contract_data.contract_number;
        return item;
    }

    const orderId = item.order_id || (orderDoc ? (orderDoc.id || orderDoc.order_id) : null) || item.id;
    const items = (orderDoc && orderDoc.items && orderDoc.items.length > 0) ? orderDoc.items : (
        item.product_name ? [{
            product_id: item.product_id,
            product_name: item.product_name,
            name: item.product_name,
            quantity: 1,
            price: item.product_price || item.total_payment
        }] : []
    );

    const totalAmount = (orderDoc && orderDoc.total_amount) || item.product_price || item.total_payment || 0;

    const contract = buildInstallmentContract({
        orderId,
        contract_number: item.contract_number || (orderDoc ? orderDoc.contract_number : null),
        customer_name: item.customer_name || (orderDoc ? orderDoc.customer_name : 'Khách hàng'),
        phone: item.phone || (orderDoc ? (orderDoc.customer_phone || orderDoc.phone) : ''),
        id_card: item.id_card || '',
        address: item.address || (orderDoc ? orderDoc.shipping_address : ''),
        items,
        term_months: item.term_months || (orderDoc ? orderDoc.term_months : 6),
        prepaid_percent: item.prepaid_percent || 0,
        prepaid_amount: item.prepaid_amount || (orderDoc ? orderDoc.prepaid_amount : 0),
        method: item.method || 'finance',
        totalAmount,
        created_at: item.created_at || (orderDoc ? orderDoc.created_at : Date.now())
    });

    item.contract_data = contract;
    item.contract = contract;
    item.contract_number = item.contract_number || contract.contract_number;
    return item;
};

// -----------------------------------------------------------
//  getInstallmentByIdController
// -----------------------------------------------------------
export const getInstallmentByIdController = async (req, res) => {
    try {
        const { id } = req.params;
        const item = await Installment.findOne(getInstallmentQuery(id)).lean();

        if (!item) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ trả góp.' });
        }

        item.id = item.id || item._id.toString();

        let orderDoc = null;
        if (item.order_id) {
            orderDoc = await Order.findOne(getOrderQuery(item.order_id)).lean();
        }

        ensureContractData(item, orderDoc);

        // Cập nhật ngầm vào database nếu trước đó chưa lưu
        Installment.updateOne(
            { _id: item._id },
            { $set: { contract_data: item.contract_data, contract_number: item.contract_number } }
        ).catch(() => {});

        return res.status(200).json({
            success: true,
            data: item
        });
    } catch (err) {
        console.error('❌ Lỗi getInstallmentByIdController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi lấy chi tiết hợp đồng trả góp.' });
    }
};

// -----------------------------------------------------------
//  getInstallmentByOrderController
// -----------------------------------------------------------
export const getInstallmentByOrderController = async (req, res) => {
    try {
        const { orderId } = req.params;
        const numOrderId = Number(orderId);
        const instConds = [];
        if (!isNaN(numOrderId) && numOrderId > 0) {
            instConds.push({ order_id: numOrderId });
        }
        if (is24Hex(String(orderId))) {
            instConds.push({ order_id: orderId });
        }
        const q = instConds.length > 0 ? (instConds.length === 1 ? instConds[0] : { $or: instConds }) : { order_id: -1 };

        let item = await Installment.findOne(q).lean();

        const orderDoc = await Order.findOne(getOrderQuery(orderId)).lean();

        if (!item && orderDoc && (orderDoc.payment_method === 'installment' || orderDoc.installment_id)) {
            if (orderDoc.installment_id) {
                item = await Installment.findOne(getInstallmentQuery(orderDoc.installment_id)).lean();
            }
        }

        if (!item && orderDoc && (orderDoc.payment_method === 'installment' || orderDoc.installment_id)) {
            const contract = buildInstallmentContract({
                orderId: orderDoc.id || orderDoc.order_id,
                contract_number: orderDoc.contract_number,
                customer_name: orderDoc.customer_name,
                phone: orderDoc.customer_phone || orderDoc.phone || '',
                address: orderDoc.shipping_address,
                email: orderDoc.customer_email || '',
                items: orderDoc.items,
                term_months: orderDoc.term_months || 6,
                prepaid_amount: orderDoc.prepaid_amount || 0,
                totalAmount: orderDoc.total_amount,
                created_at: orderDoc.created_at
            });

            return res.status(200).json({
                success: true,
                data: {
                    id: orderDoc.installment_id || orderDoc.id,
                    order_id: orderDoc.id,
                    customer_name: orderDoc.customer_name,
                    contract_number: contract.contract_number,
                    contract_data: contract,
                    contract: contract
                }
            });
        }

        if (!item) {
            return res.status(404).json({ success: false, message: 'Đơn hàng này không có hồ sơ trả góp liên kết.' });
        }

        item.id = item.id || item._id.toString();
        ensureContractData(item, orderDoc);

        Installment.updateOne(
            { _id: item._id },
            { $set: { contract_data: item.contract_data, contract_number: item.contract_number } }
        ).catch(() => {});

        return res.status(200).json({
            success: true,
            data: item
        });
    } catch (err) {
        console.error('❌ Lỗi getInstallmentByOrderController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi lấy hợp đồng trả góp của đơn hàng.' });
    }
};

// -----------------------------------------------------------
//  getMyInstallmentsController
// -----------------------------------------------------------
export const getMyInstallmentsController = async (req, res) => {
    try {
        const userId = req.user.id;
        const q = { $or: [{ user_id: userId }, { user_id: Number(userId) || -1 }, { user_id: String(userId) }] };

        const items = await Installment.find(q).sort({ created_at: -1 }).lean();

        return res.status(200).json({
            success: true,
            total: items.length,
            data: items.map(i => {
                const mapped = { ...i, id: i.id || i._id.toString() };
                ensureContractData(mapped);
                return mapped;
            })
        });
    } catch (err) {
        console.error('❌ Lỗi getMyInstallmentsController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi tải danh sách hợp đồng trả góp.' });
    }
};

// -----------------------------------------------------------
//  getAllInstallmentsController
// -----------------------------------------------------------
export const getAllInstallmentsController = async (req, res) => {
    try {
        const items = await Installment.find().sort({ created_at: -1 }).lean();

        const enriched = items.map(i => {
            const mapped = { ...i, id: i.id || i._id.toString() };
            ensureContractData(mapped);
            return mapped;
        });

        return res.status(200).json({
            success: true,
            total: enriched.length,
            data: enriched,
        });
    } catch (err) {
        console.error('❌ Lỗi getAllInstallmentsController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi lấy hồ sơ trả góp.' });
    }
};

// -----------------------------------------------------------
//  updateInstallmentStatusController
// -----------------------------------------------------------
export const updateInstallmentStatusController = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, admin_notes } = req.body;

        const validStatuses = ['pending', 'approved', 'need_info', 'rejected'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Trạng thái không hợp lệ. Chỉ chấp nhận: ${validStatuses.join(', ')}`,
            });
        }

        const updateData = { status };
        if (admin_notes !== undefined) updateData.admin_notes = admin_notes;

        const updated = await Installment.findOneAndUpdate(
            getInstallmentQuery(id),
            updateData,
            { new: true }
        ).lean();

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy hồ sơ trả góp này.',
            });
        }

        updated.id = updated.id || updated._id.toString();

        // ĐỒNG BỘ TRẠNG THÁI SANG ĐƠN HÀNG (ORDER) LIÊN KẾT
        try {
            let orderQuery = null;
            if (updated.order_id) {
                orderQuery = { $or: [{ id: Number(updated.order_id) || -1 }, { order_id: Number(updated.order_id) || -1 }] };
            } else {
                orderQuery = {
                    $or: [
                        { installment_id: Number(updated.id) || -1 },
                        {
                            user_id: updated.user_id,
                            payment_method: 'installment',
                        }
                    ]
                };
            }

            const matchedOrder = await Order.findOne(orderQuery).sort({ created_at: -1 });
            if (matchedOrder) {
                if (status === 'approved') {
                    matchedOrder.status = 'approved';
                    matchedOrder.installment_status = 'approved';
                    matchedOrder.installment_id = updated.id;
                    if (!updated.order_id) {
                        await Installment.updateOne({ _id: updated._id }, { order_id: matchedOrder.id });
                    }
                } else if (status === 'rejected') {
                    // Nếu từ chối hồ sơ trả góp -> Hủy đơn và hoàn tồn kho
                    if (matchedOrder.status !== 'cancelled') {
                        matchedOrder.status = 'cancelled';
                        matchedOrder.installment_status = 'rejected';
                        for (const item of matchedOrder.items || []) {
                            let pQuery = { id: Number(item.product_id) || -1 };
                            if (mongoose.Types.ObjectId.isValid(item.product_id)) {
                                pQuery = { $or: [{ _id: item.product_id }, { id: Number(item.product_id) || -1 }] };
                            }
                            await Product.findOneAndUpdate(pQuery, { $inc: { stock_quantity: item.quantity } });
                        }
                    }
                } else {
                    matchedOrder.installment_status = status;
                }
                await matchedOrder.save();
                console.log(`✅ Đã đồng bộ trạng thái đơn hàng #${matchedOrder.id} sang: ${matchedOrder.status}`);
            }

            // Gửi thông báo in-app đến khách hàng (UserNotification)
            if (updated.user_id) {
                const notifCount = await UserNotification.countDocuments();
                const isApproved = (status === 'approved');
                await UserNotification.create({
                    id: notifCount + 1,
                    user_id: updated.user_id,
                    title: isApproved ? '🎉 Hồ sơ trả góp đã được DUYỆT!' : (status === 'rejected' ? '❌ Hồ sơ trả góp bị từ chối' : '⏳ Cập nhật hồ sơ trả góp'),
                    message: isApproved
                        ? `Chúc mừng bạn! Hồ sơ mua trả góp cho ${updated.product_name} (Hồ sơ #TG${updated.id}) đã được Ban Quản Trị phê duyệt thành công! Nhân viên sẽ liên hệ và giao máy cho bạn.`
                        : (status === 'rejected'
                            ? `Rất tiếc! Hồ sơ mua trả góp cho ${updated.product_name} chưa đủ điều kiện phê duyệt. Ghi chú: ${admin_notes || 'Không đủ điều kiện tài chính'}.`
                            : `Hồ sơ mua trả góp cho ${updated.product_name} đã được cập nhật trạng thái: ${status}.`),
                    type: 'order',
                    is_read: false,
                });
            }
        } catch (syncErr) {
            console.error('⚠️ Lỗi đồng bộ trạng thái đơn hàng từ hồ sơ trả góp:', syncErr);
        }

        return res.status(200).json({
            success: true,
            message: 'Cập nhật trạng thái hồ sơ trả góp thành công!',
            data: updated,
        });
    } catch (err) {
        console.error('❌ Lỗi updateInstallmentStatusController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi cập nhật hồ sơ trả góp.' });
    }
};

export default {
    createInstallmentController,
    getInstallmentByIdController,
    getInstallmentByOrderController,
    getMyInstallmentsController,
    getAllInstallmentsController,
    updateInstallmentStatusController,
};
