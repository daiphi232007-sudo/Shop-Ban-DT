// ============================================================
//  src/controllers/sepay.controller.js
//  Tầng Controller: Tiếp nhận HTTP request từ SePay
// ============================================================

import * as sepayService from '../services/sepay.service.js';
import mongoose from 'mongoose';
import Order from '../models/order.model.js';

/**
 * Xử lý Webhook từ SePay
 * Endpoint: POST /api/sepay-webhook
 * 
 * SePay sẽ gửi HTTP POST request mỗi khi có biến động số dư tài khoản ngân hàng.
 * Controller này tiếp nhận, xác thực dữ liệu và gọi Service để cập nhật đơn hàng.
 * Sau khi xử lý xong, trả về mã HTTP 200 để báo cho SePay biết đã nhận webhook thành công.
 */
export const handleWebhook = async (req, res) => {
    try {
        console.log('\n------------------------------------------------------------');
        console.log(`[${new Date().toISOString()}] 🔔 Nhận tín hiệu Webhook từ SePay`);
        console.log('Headers:', JSON.stringify(req.headers['authorization'] ? { authorization: 'Bearer [PROTECTED]' } : {}));

        // 1. Kiểm tra API Key nếu bạn có cấu hình Webhook Authentication trên SePay
        // (SePay hỗ trợ cấu hình Header: Authorization: Apikey <SEPAY_API_KEY>)
        const configuredApiKey = process.env.SEPAY_API_KEY;
        if (configuredApiKey) {
            const authHeader = req.headers['authorization'];
            const expectedHeader = `Apikey ${configuredApiKey}`;
            
            if (authHeader !== expectedHeader && authHeader !== configuredApiKey) {
                console.warn('⛔ [SePay Controller] Từ chối webhook do sai Authorization Header / API Key.');
                return res.status(401).json({
                    success: false,
                    message: 'Unauthorized: SePay API Key không hợp lệ.'
                });
            }
        }

        // 2. Kiểm tra dữ liệu req.body
        const webhookData = req.body;
        if (!webhookData || Object.keys(webhookData).length === 0) {
            console.error('❌ [SePay Controller] Request body rỗng!');
            return res.status(400).json({
                success: false,
                message: 'Dữ liệu webhook không được để trống.'
            });
        }

        // 3. Gọi tầng Service để thực hiện nghiệp vụ và Transaction
        const processResult = await sepayService.processWebhook(webhookData);

        // 4. Trả về phản hồi HTTP status 200 cho SePay
        // QUAN TRỌNG: SePay quy định hệ thống của bạn PHẢI trả về HTTP Status 200,
        // nếu trả về 4xx/5xx hoặc timeout, SePay sẽ tự động gửi lại (retry) nhiều lần.
        console.log('✅ [SePay Controller] Xử lý Webhook thành công, phản hồi HTTP 200 cho SePay.');
        console.log('------------------------------------------------------------\n');

        return res.status(200).json({
            success: true,
            message: 'Webhook SePay đã được xử lý thành công.',
            result: processResult
        });

    } catch (error) {
        console.error('💥 [SePay Controller] Đã xảy ra lỗi khi xử lý Webhook SePay:', error.message);
        console.error(error.stack);
        console.log('------------------------------------------------------------\n');

        // Đối với SePay Webhook: Nếu lỗi do nội dung chuyển khoản sai cú pháp hoặc không tìm thấy đơn,
        // việc trả về status 200 kèm error message sẽ giúp tránh SePay spam retry không cần thiết.
        // Tuy nhiên nếu là lỗi kết nối hệ thống tạm thời, ta có thể trả về 500.
        const isClientError = error.message.includes('không tồn tại') || error.message.includes('không chứa mã đơn hàng');

        return res.status(isClientError ? 200 : 500).json({
            success: false,
            message: error.message || 'Lỗi máy chủ nội bộ trong quá trình xử lý Webhook.'
        });
    }
};

/**
 * Lấy cấu hình SePay công khai cho Client (Hiển thị thông tin tài khoản ngân hàng & tạo QR)
 * Endpoint: GET /api/sepay/config
 */
export const getSepayConfig = (req, res) => {
    try {
        const bank = process.env.SEPAY_BANK || 'MBBank';
        const accountNumber = process.env.SEPAY_ACCOUNT_NUMBER || '0937869128';
        const accountName = process.env.SEPAY_ACCOUNT_NAME || 'QUACH DAI PHI';
        const qrTemplate = process.env.SEPAY_QR_TEMPLATE || 'compact';

        return res.status(200).json({
            success: true,
            data: {
                bank,
                accountNumber,
                accountName,
                qrTemplate
            }
        });
    } catch (err) {
        console.error('❌ [SePay Controller] Lỗi getSepayConfig:', err);
        return res.status(500).json({
            success: false,
            message: 'Không thể tải cấu hình SePay.'
        });
    }
};

/**
 * Kiểm tra trạng thái thanh toán của đơn hàng (Phục vụ client polling chờ webhook)
 * Endpoint: GET /api/sepay/status/:orderId
 */
export const checkPaymentStatus = async (req, res) => {
    try {
        const { orderId } = req.params;
        let q = { id: Number(orderId) || -1 };
        if (mongoose.Types.ObjectId.isValid(orderId)) {
            q = { $or: [{ _id: orderId }, { id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
        } else {
            q = { $or: [{ id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
        }

        const order = await Order.findOne(q).lean();

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đơn hàng trong hệ thống.'
            });
        }

        const isPaid = (
            order.status === 'Thanh toán thành công' ||
            order.status === 'Đã thanh toán' ||
            order.status === 'completed' ||
            order.status === 'paid'
        );

        return res.status(200).json({
            success: true,
            data: {
                orderId: order.id || order.order_id || order._id.toString(),
                status: order.status,
                isPaid,
                paymentMethod: order.payment_method,
                totalAmount: order.total_amount,
                note: order.notes,
                createdAt: order.created_at
            }
        });
    } catch (err) {
        console.error('❌ [SePay Controller] Lỗi checkPaymentStatus:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi máy chủ khi kiểm tra trạng thái thanh toán.'
        });
    }
};

/**
 * Giả lập thanh toán SePay phục vụ kiểm thử & demo
 * Endpoint: POST /api/sepay/simulate
 */
export const simulatePaymentController = async (req, res) => {
    try {
        const { orderId } = req.body || {};
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng cung cấp orderId để giả lập thanh toán.'
            });
        }

        const result = await sepayService.simulateSepayPayment(orderId);
        return res.status(200).json({
            success: true,
            message: `Giả lập thanh toán SePay thành công cho đơn #${orderId}!`,
            data: result
        });
    } catch (err) {
        console.error('❌ [SePay Controller] Lỗi simulatePaymentController:', err.message);
        return res.status(400).json({
            success: false,
            message: err.message || 'Lỗi khi giả lập thanh toán SePay.'
        });
    }
};

/**
 * Khách hàng gửi xác nhận đã chuyển khoản thành công và chờ admin duyệt
 * Endpoint: POST /api/sepay/confirm-transfer
 */
export const confirmTransferController = async (req, res) => {
    try {
        const { orderId } = req.body || {};
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng cung cấp mã đơn hàng (orderId).'
            });
        }

        let q = { id: Number(orderId) || -1 };
        if (mongoose.Types.ObjectId.isValid(orderId)) {
            q = { $or: [{ _id: orderId }, { id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
        } else {
            q = { $or: [{ id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
        }

        const order = await Order.findOne(q);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: `Không tìm thấy đơn hàng #${orderId}.`
            });
        }

        const transferNote = `[Khách xác nhận lúc ${new Date().toLocaleString('vi-VN')}]: Đã chuyển khoản qua mã QR SePay/VietQR. Đang chờ Quản trị viên (Admin) đối soát và duyệt đơn hàng.`;
        order.notes = order.notes ? `${order.notes}\n${transferNote}` : transferNote;
        if (order.status !== 'completed' && order.status !== 'Đã thanh toán' && order.status !== 'Thanh toán thành công') {
            order.status = 'Chờ thanh toán';
        }
        await order.save();

        if (order.user_id) {
            try {
                const notifModule = await import('../models/notification.model.js');
                const UserNotification = notifModule.default || notifModule.UserNotification;
                if (UserNotification) {
                    const notifCount = await UserNotification.countDocuments();
                    await UserNotification.create({
                        id: notifCount + 1,
                        user_id: order.user_id,
                        title: `Đã gửi xác nhận thanh toán đơn hàng #${orderId}`,
                        message: `Bạn đã gửi xác nhận chuyển khoản cho đơn hàng #${orderId}. Đơn hàng đang đợi Quản trị viên (Admin) kiểm tra và duyệt thanh toán.`,
                        type: 'order_status',
                        reference_id: orderId,
                    });
                }
            } catch (errNotif) {
                console.warn('⚠️ Lỗi tạo thông báo user:', errNotif.message);
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Đã gửi xác nhận chuyển khoản thành công! Đơn hàng đang đợi Admin duyệt.',
            data: {
                orderId: order.id || order.order_id,
                status: order.status,
                notes: order.notes
            }
        });
    } catch (err) {
        console.error('❌ [SePay Controller] Lỗi confirmTransferController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi máy chủ khi gửi xác nhận chuyển khoản.'
        });
    }
};

