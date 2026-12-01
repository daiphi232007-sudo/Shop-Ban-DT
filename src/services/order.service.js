// ============================================================
//  src/services/order.service.js
//  Xử lý nghiệp vụ Đơn hàng, Checkout, Trả kho, Lịch sử đơn hàng (MongoDB & Mongoose)
// ============================================================

import mongoose from 'mongoose';
import Order from '../models/order.model.js';
import Product from '../models/product.model.js';
import Installment from '../models/installment.model.js';
import Voucher from '../models/voucher.model.js';
import User from '../models/user.model.js';
import { buildInstallmentContract } from '../utils/contract.util.js';

const createAppError = (message, statusCode = 400) => {
    const err = new Error(message);
    err.isOperational = true;
    err.statusCode = statusCode;
    return err;
};

// -----------------------------------------------------------
//  createOrder - Xử lý checkout COD, QR, Chuyển khoản, Trả góp
//  TÍNH NĂNG TRANSACTION KHÓA DÒNG (ROW-LEVEL LOCK / ATOMIC LOCK):
//  - Trong PostgreSQL: Sử dụng BEGIN TRANSACTION -> SELECT ... FOR UPDATE -> UPDATE products -> COMMIT.
//  - Trong MongoDB: Sử dụng Product.findOneAndUpdate với điều kiện { stock_quantity: { $gte: item.quantity } }
//    và { $inc: { stock_quantity: -item.quantity } } để khóa và trừ tồn kho nguyên tử, loại trừ 100% Race Condition.
// -----------------------------------------------------------
export const createOrder = async ({
    userId = null,
    shippingAddress,
    items,
    phone = null,
    customerName = null,
    paymentMethod = 'cod',
    note = null,
    installmentData = null,
    voucherCode = null,
}) => {
    if (!items || !Array.isArray(items) || items.length === 0) {
        throw createAppError('Giỏ hàng trống. Vui lòng chọn ít nhất 1 sản phẩm.', 400);
    }

    let totalAmount = 0;
    const enrichedItems = [];
    const deductedProducts = []; // Lưu lại để rollback nếu có lỗi xảy ra

    try {
        // 1. Kiểm tra từng sản phẩm và trừ kho với tính nguyên tử (Atomic Lock tương đương FOR UPDATE)
        const now = new Date();
        for (const item of items) {
            const idCondition = mongoose.Types.ObjectId.isValid(item.product_id)
                ? { $or: [{ _id: item.product_id }, { id: Number(item.product_id) || -1 }] }
                : { id: Number(item.product_id) || -1 };

            // Điều kiện khóa: chưa bị khóa, hoặc đã hết hạn, hoặc được giữ bởi chính user này
            const lockCondition = {
                $or: [
                    { locked_by: null },
                    { lock_expires_at: { $lte: now } },
                    ...(userId ? [
                        { locked_by: userId },
                        { locked_by: Number(userId) || -1 },
                        { locked_by: String(userId) }
                    ] : [])
                ]
            };

            const pQuery = {
                $and: [
                    idCondition,
                    { stock_quantity: { $gte: item.quantity } },
                    lockCondition
                ]
            };

            const product = await Product.findOneAndUpdate(
                pQuery,
                {
                    $inc: { stock_quantity: -item.quantity },
                    $set: {
                        locked_by: null,
                        locked_at: null,
                        lock_expires_at: null
                    }
                },
                { new: true }
            );

            if (!product) {
                // Kiểm tra xem sản phẩm không tồn tại, hết hàng hay đang bị người khác khóa
                const existingProd = await Product.findOne(idCondition);
                if (!existingProd) {
                    throw createAppError(`Sản phẩm với ID ${item.product_id} không tồn tại.`, 404);
                } else if (existingProd.stock_quantity < item.quantity) {
                    throw createAppError(
                        `Sản phẩm "${existingProd.name}" không đủ hàng trong kho. ` +
                        `Kho hiện còn: ${existingProd.stock_quantity}, bạn cần: ${item.quantity}.`,
                        409
                    );
                } else if (existingProd.locked_by && existingProd.lock_expires_at && new Date(existingProd.lock_expires_at) > now) {
                    throw createAppError(
                        `Chiếc máy cuối cùng "${existingProd.name}" đang bị tạm khóa trong giỏ hàng của một khách hàng khác. Vui lòng quay lại sau!`,
                        409
                    );
                } else {
                    throw createAppError(
                        `Sản phẩm "${existingProd.name}" hiện không thể thanh toán. Vui lòng thử lại sau.`,
                        409
                    );
                }
            }

            deductedProducts.push({
                product_id: product.id || product._id.toString(),
                quantity: item.quantity
            });

            const itemPrice = parseFloat(product.price);
            totalAmount += item.quantity * itemPrice;

            enrichedItems.push({
                product_id: product.id || product._id.toString(),
                product_name: product.name,
                product_brand: product.brand || '',
                price: itemPrice,
                quantity: item.quantity,
                color: item.color || null,
                storage: item.storage || null,
                image_url: product.image_url || '',
            });
        }
    } catch (err) {
        // Rollback hoàn lại số lượng đã trừ nếu một trong các sản phẩm bị lỗi
        for (const dp of deductedProducts) {
            let pQuery = { id: Number(dp.product_id) || -1 };
            if (mongoose.Types.ObjectId.isValid(dp.product_id)) {
                pQuery = { $or: [{ _id: dp.product_id }, { id: Number(dp.product_id) || -1 }] };
            }
            await Product.findOneAndUpdate(pQuery, { $inc: { stock_quantity: dp.quantity } });
        }
        throw err;
    }

    // 2. Xử lý Voucher giảm giá nếu có
    let discountAmount = 0;
    let appliedVoucherCode = null;
    if (voucherCode) {
        const cleanVoucher = voucherCode.trim().toUpperCase();
        const voucher = await Voucher.findOne({ code: cleanVoucher, is_active: true });
        if (voucher) {
            const minOrder = parseFloat(voucher.min_order_amount) || 0;
            if (totalAmount >= minOrder) {
                if (voucher.discount_percent > 0) {
                    discountAmount = (totalAmount * voucher.discount_percent) / 100;
                    if (voucher.max_discount && voucher.max_discount > 0 && discountAmount > parseFloat(voucher.max_discount)) {
                        discountAmount = parseFloat(voucher.max_discount);
                    }
                } else if (voucher.discount_amount > 0) {
                    discountAmount = parseFloat(voucher.discount_amount);
                }
                discountAmount = Math.min(discountAmount, totalAmount);
                appliedVoucherCode = voucher.code;

                // Tăng số lượt dùng
                voucher.used_count = (voucher.used_count || 0) + 1;
                await voucher.save();
            }
        }
    }

    const finalAmount = Math.max(0, totalAmount - discountAmount);

    // 3. Xác định trạng thái ban đầu
    const isSepay = (paymentMethod === 'sepay' || paymentMethod === 'qr' || paymentMethod === 'bank');
    const initialStatus = isSepay ? 'Chờ thanh toán' : 'pending';

    // 4. Tự sinh numeric id tiếp theo
    const count = await Order.countDocuments();
    const newOrderId = count + 1;

    // 5. Tạo document đơn hàng trong MongoDB
    const orderDoc = await Order.create({
        id: newOrderId,
        order_id: newOrderId,
        user_id: userId,
        total_amount: finalAmount,
        discount_amount: discountAmount,
        voucher_code: appliedVoucherCode,
        shipping_address: shippingAddress,
        phone: phone || '',
        customer_name: customerName || 'Khách vãng lai',
        payment_method: paymentMethod,
        notes: note || '',
        status: initialStatus,
        payment_status: 'unpaid',
        items: enrichedItems,
    });

    const newOrder = orderDoc.toObject();
    newOrder.id = newOrder.id || newOrder.order_id || newOrder._id.toString();
    newOrder.order_id = newOrder.id;

    // 6. Nếu có hồ sơ trả góp -> Lưu vào collection installments
    let installmentRecord = null;
    let contractHtml = null;

    if (paymentMethod === 'installment' && installmentData) {
        const instCount = await Installment.countDocuments();
        const instId = instCount + 1;

        const firstProduct = enrichedItems[0];

        contractHtml = buildInstallmentContract({
            orderId: newOrder.id,
            customer: {
                customer_name: customerName || installmentData.customer_name,
                phone: phone || installmentData.phone,
                id_card: installmentData.id_card,
                address: shippingAddress,
                email: installmentData.email || '',
                id_card_date: installmentData.id_card_date,
                id_card_place: installmentData.id_card_place,
                birth_date: installmentData.birth_date,
                monthly_income: installmentData.monthly_income,
            },
            items: enrichedItems,
            plan: installmentData,
            totalAmount: finalAmount,
        });

        const instDoc = await Installment.create({
            id: instId,
            order_id: newOrder.id,
            user_id: userId,
            product_id: firstProduct ? firstProduct.product_id : null,
            product_name: firstProduct ? firstProduct.product_name : 'Điện thoại',
            product_price: finalAmount,
            product_image: firstProduct ? firstProduct.image_url : '',
            product_brand: firstProduct ? firstProduct.product_brand : '',
            customer_name: customerName || installmentData.customer_name || 'Khách hàng',
            phone: phone || installmentData.phone || '',
            id_card: installmentData.id_card || '',
            address: shippingAddress,
            method: installmentData.method || 'finance',
            term_months: parseInt(installmentData.term_months, 10) || 6,
            prepaid_percent: parseFloat(installmentData.prepaid_percent) || 0,
            prepaid_amount: parseFloat(installmentData.prepaid_amount) || 0,
            monthly_payment: parseFloat(installmentData.monthly_payment) || 0,
            total_payment: finalAmount,
            status: 'pending',
            admin_notes: `Hồ sơ gắn với Đơn hàng #${newOrder.id}`,
            contract_number: contractHtml?.contract_number || ('HĐTG-2026-' + newOrder.id),
            contract_data: contractHtml,
        });

        installmentRecord = instDoc.toObject();
        installmentRecord.id = installmentRecord.id || installmentRecord._id.toString();

        // Cập nhật thông tin trả góp vào chính bản ghi Order
        await Order.updateOne({ _id: orderDoc._id }, {
            installment_id: instId,
            installment_status: 'pending',
            contract_number: contractHtml?.contract_number || ('HĐTG-2026-' + newOrder.id),
            contract_data: contractHtml,
            term_months: parseInt(installmentData.term_months, 10) || 6,
            monthly_payment: parseFloat(installmentData.monthly_payment) || 0,
            prepaid_amount: parseFloat(installmentData.prepaid_amount) || 0,
        });
        newOrder.installment_id = instId;
        newOrder.installment_status = 'pending';
        newOrder.contract_number = contractHtml?.contract_number || ('HĐTG-2026-' + newOrder.id);
        newOrder.contract_data = contractHtml;
        newOrder.contract = contractHtml;
    }

    return {
        ...newOrder,
        id: newOrder.id,
        order_id: newOrder.id,
        order: newOrder,
        items: enrichedItems,
        installment: installmentRecord,
        contract: contractHtml,
        contract_data: contractHtml,
    };
};

// -----------------------------------------------------------
//  getOrdersByUser - Lấy lịch sử đơn hàng của một người dùng
// -----------------------------------------------------------
export const getOrdersByUser = async (userId) => {
    let query = { user_id: userId };
    if (mongoose.Types.ObjectId.isValid(userId)) {
        query = { $or: [{ user_id: userId }, { user_id: Number(userId) || -1 }] };
    }

    const orders = await Order.find(query).sort({ created_at: -1 }).lean();
    const userInsts = await Installment.find({
        $or: [{ user_id: userId }, { user_id: Number(userId) || -1 }, { user_id: String(userId) }]
    }).lean();

    return orders.map(o => {
        const orderId = o.id || o.order_id || o._id.toString();
        let status = o.status;
        let installment_status = o.installment_status || null;
        let contract_number = o.contract_number || '';
        let term_months = o.term_months;
        let monthly_payment = o.monthly_payment;
        let prepaid_amount = o.prepaid_amount;
        let contract_data = o.contract_data || null;

        if (o.payment_method === 'installment' || o.installment_id) {
            // Tìm hồ sơ trả góp khớp
            const matchedInst = userInsts.find(i => 
                (i.order_id && String(i.order_id) === String(orderId)) ||
                (o.installment_id && (i.id === o.installment_id || i._id.toString() === String(o.installment_id))) ||
                (o.items && o.items.some(item => item.product_name === i.product_name))
            );

            if (matchedInst) {
                installment_status = matchedInst.status;
                contract_number = contract_number || matchedInst.contract_number || ('HĐTG-2026-' + matchedInst.id);
                term_months = term_months || matchedInst.term_months;
                monthly_payment = monthly_payment || matchedInst.monthly_payment;
                prepaid_amount = prepaid_amount || matchedInst.prepaid_amount;
                contract_data = contract_data || matchedInst.contract_data;

                // Đồng bộ nếu hồ sơ đã duyệt mà đơn còn pending
                if (matchedInst.status === 'approved' && (status === 'pending' || status === 'awaiting_approval' || status === 'Chờ duyệt')) {
                    status = 'approved';
                    Order.updateOne({ _id: o._id }, {
                        status: 'approved',
                        installment_status: 'approved',
                        installment_id: matchedInst.id,
                        order_id: o.id || orderId,
                    }).catch(() => {});
                    if (!matchedInst.order_id) {
                        Installment.updateOne({ _id: matchedInst._id }, { order_id: o.id || orderId }).catch(() => {});
                    }
                } else if (matchedInst.status === 'rejected' && status === 'pending') {
                    status = 'cancelled';
                    Order.updateOne({ _id: o._id }, {
                        status: 'cancelled',
                        installment_status: 'rejected',
                    }).catch(() => {});
                }
            }

            if (!contract_data) {
                contract_data = buildInstallmentContract({
                    orderId,
                    contract_number,
                    customer_name: o.customer_name || (matchedInst ? matchedInst.customer_name : 'Khách hàng'),
                    phone: o.customer_phone || (matchedInst ? matchedInst.phone : ''),
                    id_card: matchedInst ? matchedInst.id_card : '',
                    address: o.shipping_address,
                    email: o.customer_email || '',
                    items: o.items,
                    term_months: term_months || 6,
                    prepaid_amount: prepaid_amount || 0,
                    totalAmount: o.total_amount,
                    created_at: o.created_at
                });
            }
        }

        return {
            ...o,
            order_id: orderId,
            id: orderId,
            status,
            installment_status,
            contract_number,
            contract_data,
            contract: contract_data,
            term_months,
            monthly_payment,
            prepaid_amount,
            items: o.items || [],
        };
    });
};

// -----------------------------------------------------------
//  getAllOrders - Dành cho Quản trị viên
// -----------------------------------------------------------
export const getAllOrders = async () => {
    const orders = await Order.find().sort({ created_at: -1 }).lean();
    const allInsts = await Installment.find().lean();

    return orders.map(o => {
        const orderId = o.id || o.order_id || o._id.toString();
        let status = o.status;
        let installment_status = o.installment_status || null;
        let contract_number = o.contract_number || '';
        let term_months = o.term_months;
        let monthly_payment = o.monthly_payment;
        let prepaid_amount = o.prepaid_amount;
        let contract_data = o.contract_data || null;

        if (o.payment_method === 'installment' || o.installment_id) {
            const matchedInst = allInsts.find(i => 
                (i.order_id && String(i.order_id) === String(orderId)) ||
                (o.installment_id && (i.id === o.installment_id || i._id.toString() === String(o.installment_id))) ||
                (o.items && o.items.some(item => item.product_name === i.product_name))
            );

            if (matchedInst) {
                installment_status = matchedInst.status;
                contract_number = contract_number || matchedInst.contract_number || ('HĐTG-2026-' + matchedInst.id);
                term_months = term_months || matchedInst.term_months;
                monthly_payment = monthly_payment || matchedInst.monthly_payment;
                prepaid_amount = prepaid_amount || matchedInst.prepaid_amount;
                contract_data = contract_data || matchedInst.contract_data;

                if (matchedInst.status === 'approved' && (status === 'pending' || status === 'awaiting_approval' || status === 'Chờ duyệt')) {
                    status = 'approved';
                }
            }

            if (!contract_data) {
                contract_data = buildInstallmentContract({
                    orderId,
                    contract_number,
                    customer_name: o.customer_name || (matchedInst ? matchedInst.customer_name : 'Khách hàng'),
                    phone: o.customer_phone || (matchedInst ? matchedInst.phone : ''),
                    id_card: matchedInst ? matchedInst.id_card : '',
                    address: o.shipping_address,
                    email: o.customer_email || '',
                    items: o.items,
                    term_months: term_months || 6,
                    prepaid_amount: prepaid_amount || 0,
                    totalAmount: o.total_amount,
                    created_at: o.created_at
                });
            }
        }

        return {
            ...o,
            order_id: orderId,
            id: orderId,
            status,
            installment_status,
            contract_number,
            contract_data,
            contract: contract_data,
            term_months,
            monthly_payment,
            prepaid_amount,
            customer_email: o.customer_email || '',
            items: o.items || [],
        };
    });
};

// -----------------------------------------------------------
//  updateOrderStatus - Cập nhật trạng thái đơn (Hoàn kho nếu hủy)
// -----------------------------------------------------------
export const updateOrderStatus = async (orderId, status) => {
    let query = { id: Number(orderId) || -1 };
    if (mongoose.Types.ObjectId.isValid(orderId)) {
        query = { $or: [{ _id: orderId }, { id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    } else {
        query = { $or: [{ id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    }

    const currentOrder = await Order.findOne(query);
    if (!currentOrder) return null;

    // Nếu đơn hàng bị hủy -> Tự động hoàn lại số lượng tồn kho
    if (status === 'cancelled' && currentOrder.status !== 'cancelled') {
        for (const item of currentOrder.items) {
            let pQuery = { id: Number(item.product_id) || -1 };
            if (mongoose.Types.ObjectId.isValid(item.product_id)) {
                pQuery = { $or: [{ _id: item.product_id }, { id: Number(item.product_id) || -1 }] };
            }
            await Product.findOneAndUpdate(pQuery, { 
                $inc: { stock_quantity: item.quantity },
                $set: { locked_by: null, locked_at: null, lock_expires_at: null }
            });
        }
        console.log(`📦 Đã hoàn trả tồn kho và mở khóa cho các sản phẩm trong đơn #${orderId}`);
    }

    currentOrder.status = status;
    await currentOrder.save();

    const obj = currentOrder.toObject();
    obj.order_id = obj.order_id || obj.id || obj._id.toString();
    obj.id = obj.order_id;
    return obj;
};

export default {
    createOrder,
    getOrdersByUser,
    getAllOrders,
    updateOrderStatus,
};
