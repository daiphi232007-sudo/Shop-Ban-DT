// ============================================================
//  src/routes/installment.route.js
// ============================================================

import { Router } from 'express';
import { verifyToken, verifyStaffOrAdmin, verifySalesOrAdmin, optionalAuth } from '../middlewares/auth.middleware.js';
import {
    createInstallmentController,
    getAllInstallmentsController,
    updateInstallmentStatusController,
    getInstallmentByIdController,
    getInstallmentByOrderController,
    getMyInstallmentsController,
} from '../controllers/installment.controller.js';

const router = Router();

// POST /api/installments - Nộp hồ sơ trả góp
router.post('/', optionalAuth, createInstallmentController);

// GET /api/installments/my - Khách hàng xem danh sách hợp đồng trả góp của mình
router.get('/my', verifyToken, getMyInstallmentsController);

// GET /api/installments/order/:orderId - Lấy hợp đồng trả góp theo mã đơn hàng
router.get('/order/:orderId', optionalAuth, getInstallmentByOrderController);

// GET /api/installments - Xem danh sách hồ sơ (Admin / Staff)
router.get('/', verifyToken, verifyStaffOrAdmin, getAllInstallmentsController);

// GET /api/installments/:id - Xem chi tiết hợp đồng trả góp theo ID
router.get('/:id', optionalAuth, getInstallmentByIdController);

// PATCH /api/installments/:id/status - Duyệt / Từ chối / Bổ sung hồ sơ
router.patch('/:id/status', verifyToken, verifySalesOrAdmin, updateInstallmentStatusController);

export default router;
