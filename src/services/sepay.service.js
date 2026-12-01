// ============================================================
//  src/services/sepay.service.js
//  Tầng Service: Xử lý nghiệp vụ Webhook từ cổng thanh toán SePay (Mongoose MongoDB)
// ============================================================

import mongoose from 'mongoose';
import Order from '../models/order.model.js';
import UserNotification from '../models/notification.model.js';

export const extractOrderId = (content) => {
    if (!content || typeof content !== 'string') return null;

    const normalized = content.trim().toUpperCase();

    // 1. Tìm các tiền tố thường dùng trong đơn hàng: DH, DONHANG, ORDER, PHI, BILL, HD kèm theo số ID
    const prefixMatch = normalized.match(/(?:DH|DONHANG|ORDER|PHI|BILL|HD)[\s_-]*(\d+)/i);
    if (prefixMatch && prefixMatch[1]) {
        return parseInt(prefixMatch[1], 10);
    }

    // 2. Dự phòng: Tìm bất kỳ cụm số độc lập nào trong nội dung chuyển khoản
    const numberMatch = normalized.match(/\b\d+\b/);
    if (numberMatch) {
        return parseInt(numberMatch[0], 10);
    }

    return null;
};

export const processWebhook = async (webhookData) => {
    console.log('\n============================================================');
    console.log('📥 [SePay Service] Bắt đầu xử lý Webhook thanh toán...');
    console.log('📦 Dữ liệu nhận từ SePay:', JSON.stringify(webhookData, null, 2));

    const {
        id: transactionId,
        gateway,
        transactionDate,
        content,
        description,
        transferType,
        transferAmount,
        referenceCode
    } = webhookData || {};

    if (transferType && transferType !== 'in') {
        console.warn(`⚠️ [SePay Service] Bỏ qua vì transferType không phải là 'in' (loại: ${transferType})`);
        return {
            processed: false,
            message: `Bỏ qua giao dịch không phải tiền vào (transferType: ${transferType})`
        };
    }

    const transferContent = content || description || '';
    const orderId = extractOrderId(transferContent);

    if (!orderId) {
        console.error(`❌ [SePay Service] Không thể trích xuất ID đơn hàng từ nội dung: "${transferContent}"`);
        throw new Error(`Nội dung chuyển khoản "${transferContent}" không chứa mã đơn hàng hợp lệ.`);
    }

    console.log(`🔍 [SePay Service] Trích xuất thành công Đơn hàng ID: #${orderId}`);

    let q = { id: Number(orderId) || -1 };
    if (mongoose.Types.ObjectId.isValid(orderId)) {
        q = { $or: [{ _id: orderId }, { id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    } else {
        q = { $or: [{ id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    }

    const order = await Order.findOne(q);
    if (!order) {
        console.error(`❌ [SePay Service] Không tìm thấy đơn hàng #${orderId} trong cơ sở dữ liệu.`);
        throw new Error(`Đơn hàng #${orderId} không tồn tại trong hệ thống.`);
    }

    if (order.status === 'completed' || order.status === 'Đã thanh toán' || order.status === 'Thanh toán thành công') {
        console.log(`ℹ️ [SePay Service] Đơn hàng #${orderId} đã được thanh toán trước đó.`);
        return {
            processed: true,
            alreadyPaid: true,
            orderId: order.id || order._id.toString(),
            currentStatus: order.status,
            message: `Đơn hàng #${orderId} đã ở trạng thái thanh toán trước đó.`
        };
    }

    const receivedAmount = parseFloat(transferAmount) || 0;
    const requiredAmount = parseFloat(order.total_amount) || 0;
    console.log(`💰 [SePay Service] Đơn hàng #${orderId}: Cần thanh toán = ${requiredAmount.toLocaleString('vi-VN')} VND | Thực nhận = ${receivedAmount.toLocaleString('vi-VN')} VND`);

    const updateNote = [
        order.notes || '',
        `[SePay ${gateway || 'Bank'}]: Khách đã chuyển ${receivedAmount.toLocaleString('vi-VN')} VND vào lúc ${transactionDate || new Date().toISOString()}. Mã GD SePay: #${transactionId || 'N/A'}, Mã Ref: ${referenceCode || 'N/A'}`
    ].filter(Boolean).join('\n');

    order.status = 'completed';
    order.payment_method = 'sepay_qr';
    order.payment_status = 'paid';
    order.notes = updateNote;
    order.paid_at = new Date();
    await order.save();

    // Tạo thông báo cho người dùng
    if (order.user_id) {
        try {
            const notifCount = await UserNotification.countDocuments();
            await UserNotification.create({
                id: notifCount + 1,
                user_id: order.user_id,
                title: `Thanh toán thành công đơn hàng #${orderId}`,
                message: `Đơn hàng #${orderId} của bạn đã được thanh toán thành công số tiền ${receivedAmount.toLocaleString('vi-VN')} VND qua SePay (${gateway || 'Ngân hàng'}). Đơn hàng đang được chuẩn bị để giao tới bạn!`,
                type: 'order_status',
                reference_id: orderId,
            });
            console.log(`🔔 [SePay Service] Đã tạo thông báo đơn hàng cho User ID: ${order.user_id}`);
        } catch (notifyErr) {
            console.warn('⚠️ [SePay Service] Không thể tạo user_notifications:', notifyErr.message);
        }
    }

    console.log(`✅ [SePay Service] Đơn hàng #${orderId} đã chuyển sang trạng thái "completed".`);
    console.log('============================================================\n');

    return {
        processed: true,
        orderId: order.id || order._id.toString(),
        status: order.status,
        totalAmount: order.total_amount,
        receivedAmount,
        gateway,
        transactionId,
        referenceCode,
    };
};

export const simulateSepayPayment = async (orderId) => {
    let q = { id: Number(orderId) || -1 };
    if (mongoose.Types.ObjectId.isValid(orderId)) {
        q = { $or: [{ _id: orderId }, { id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    } else {
        q = { $or: [{ id: Number(orderId) || -1 }, { order_id: Number(orderId) || -1 }] };
    }

    const order = await Order.findOne(q).lean();
    if (!order) {
        throw new Error(`Đơn hàng #${orderId} không tồn tại trong hệ thống.`);
    }

    const mockWebhookData = {
        id: Math.floor(100000 + Math.random() * 900000),
        gateway: process.env.SEPAY_BANK || 'MBBank',
        transactionDate: new Date().toISOString(),
        accountNumber: process.env.SEPAY_ACCOUNT_NUMBER || '0937869128',
        content: `DH${orderId} chuyen khoan thanh toan don hang`,
        description: `SEPAY DH${orderId}`,
        transferType: 'in',
        transferAmount: parseFloat(order.total_amount),
        referenceCode: `MOCK_REF_${Date.now()}`
    };

    console.log(`🧪 [SePay Service] Đang kích hoạt giả lập thanh toán SePay cho đơn #${orderId}...`);
    return await processWebhook(mockWebhookData);
};

export default {
    extractOrderId,
    processWebhook,
    simulateSepayPayment,
};
