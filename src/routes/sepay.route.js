// ============================================================
//  src/routes/sepay.route.js
//  Tầng Route: Định nghĩa endpoint tiếp nhận Webhook SePay
// ============================================================

import { Router } from 'express';
import {
    handleWebhook,
    getSepayConfig,
    checkPaymentStatus,
    simulatePaymentController,
    confirmTransferController
} from '../controllers/sepay.controller.js';

const router = Router();

// ============================================================
//  WEBHOOK SEPAY
// ============================================================
router.post('/sepay-webhook', handleWebhook);
router.post('/sepay/webhook', handleWebhook);
router.post('/webhook', handleWebhook);
router.post('/', handleWebhook);

// ============================================================
//  CẤU HÌNH & TRẠNG THÁI THANH TOÁN SEPAY
// ============================================================
// Lấy cấu hình tài khoản ngân hàng SePay để tạo QR
router.get('/sepay/config', getSepayConfig);

// Kiểm tra trạng thái thanh toán đơn hàng (polling)
router.get('/sepay/status/:orderId', checkPaymentStatus);

// Giả lập Webhook SePay (Dành cho kiểm thử / demo chấm điểm)
router.post('/sepay/simulate', simulatePaymentController);

// Khách hàng xác nhận đã chuyển khoản và đợi admin duyệt
router.post('/sepay/confirm-transfer', confirmTransferController);

export default router;

