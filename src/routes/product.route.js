// ============================================================
//  src/routes/product.route.js
// ============================================================

import { Router } from 'express';
import { verifyToken, verifyAdmin, verifyWarehouseOrAdmin, optionalAuth } from '../middlewares/auth.middleware.js';
import {
    getAllProductsController,
    getProductByIdController,
    getSampleImagesController,
    createProductController,
    updateProductController,
    deleteProductController,
    lockProductCartController,
    unlockProductCartController,
} from '../controllers/product.controller.js';

const router = Router();

// GET /api/products/sample-images - Quét thư mục ảnh mẫu thực tế
router.get('/sample-images', getSampleImagesController);

// GET /api/products - Xem danh sách sản phẩm (hỗ trợ optionalAuth để biết sản phẩm có bị khóa bởi ai)
router.get('/', optionalAuth, getAllProductsController);

// GET /api/products/:productId - Xem chi tiết sản phẩm
router.get('/:productId', optionalAuth, getProductByIdController);

// POST /api/products/:productId/lock-cart - Khóa tạm sản phẩm khi còn 1 máy và khách thêm vào giỏ hàng
router.post('/:productId/lock-cart', verifyToken, lockProductCartController);

// POST /api/products/:productId/unlock-cart - Mở khóa sản phẩm khi khách xóa khỏi giỏ hoặc hủy
router.post('/:productId/unlock-cart', verifyToken, unlockProductCartController);

// POST /api/products - Thêm sản phẩm mới (Admin hoặc Warehouse)
router.post('/', verifyToken, verifyWarehouseOrAdmin, createProductController);

// PUT /api/products/:productId - Cập nhật sản phẩm (Admin hoặc Warehouse)
router.put('/:productId', verifyToken, verifyWarehouseOrAdmin, updateProductController);

// DELETE /api/products/:productId - Xóa sản phẩm (Chỉ Admin)
router.delete('/:productId', verifyToken, verifyAdmin, deleteProductController);

export default router;
