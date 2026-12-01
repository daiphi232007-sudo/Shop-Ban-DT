// ============================================================
//  src/routes/support.route.js
// ============================================================

import { Router } from 'express';
import { verifyToken, verifyStaffOrAdmin, verifySalesOrAdmin, optionalAuth } from '../middlewares/auth.middleware.js';
import {
    createContactController,
    getAllContactsController,
    updateContactStatusController,
} from '../controllers/support.controller.js';

const router = Router();

// POST /api/contacts - Khách gửi form liên hệ
router.post('/', optionalAuth, createContactController);

// GET /api/contacts - CSKH / Admin xem danh sách liên hệ
router.get('/', verifyToken, verifyStaffOrAdmin, getAllContactsController);

// PATCH /api/contacts/:id - Cập nhật trạng thái và phản hồi
router.patch('/:id', verifyToken, verifySalesOrAdmin, updateContactStatusController);

export default router;
