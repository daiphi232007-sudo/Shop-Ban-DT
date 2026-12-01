// ============================================================
//  src/controllers/product.controller.js
//  Xử lý request liên quan đến sản phẩm
// ============================================================

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as productModel from '../models/product.model.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Quét toàn bộ ảnh mẫu thực tế có trong thư mục public/images
export const getSampleImagesController = async (req, res) => {
    try {
        const publicDir = path.join(__dirname, '..', '..', 'public');
        const imagesBaseDir = path.join(publicDir, 'images');

        const result = {
            Apple: [],
            Samsung: [],
            Xiaomi: [],
            OPPO: [],
            vivo: [],
            Other: [],
        };

        if (fs.existsSync(imagesBaseDir)) {
            const scanDir = (dir, relPrefix = '/images') => {
                const entries = fs.readdirSync(dir, { withFileTypes: true });
                for (const entry of entries) {
                    const fullPath = path.join(dir, entry.name);
                    const relUrl = `${relPrefix}/${entry.name}`.replace(/\\/g, '/');

                    if (entry.isDirectory()) {
                        scanDir(fullPath, relUrl);
                    } else if (/\.(jpg|jpeg|png|webp|gif|svg)$/i.test(entry.name)) {
                        // Phân loại brand dựa vào tên folder hoặc tên file
                        const lowerUrl = relUrl.toLowerCase();
                        let brandKey = 'Other';
                        if (lowerUrl.includes('/apple/')) brandKey = 'Apple';
                        else if (lowerUrl.includes('/samsung/')) brandKey = 'Samsung';
                        else if (lowerUrl.includes('/xiaomi/')) brandKey = 'Xiaomi';
                        else if (lowerUrl.includes('/oppo/')) brandKey = 'OPPO';
                        else if (lowerUrl.includes('/vivo/')) brandKey = 'vivo';

                        result[brandKey].push({
                            file: entry.name,
                            url: relUrl,
                            brand: brandKey,
                        });
                    }
                }
            };

            scanDir(imagesBaseDir);
        }

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (err) {
        console.error('❌ Lỗi getSampleImagesController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi quét thư mục ảnh mẫu.' });
    }
};

// Lấy danh sách tất cả sản phẩm
export const getAllProductsController = async (req, res) => {
    try {
        const currentUserId = req.user ? (req.user.id || req.user._id) : null;
        const products = await productModel.getAllProducts(currentUserId);
        return res.status(200).json({
            success: true,
            total: products.length,
            data: products,
        });
    } catch (err) {
        console.error('❌ Lỗi getAllProducts:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server.' });
    }
};

// Lấy chi tiết 1 sản phẩm
export const getProductByIdController = async (req, res) => {
    try {
        const { productId } = req.params;
        const currentUserId = req.user ? (req.user.id || req.user._id) : null;
        const product = await productModel.getProductById(productId, currentUserId);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sản phẩm.',
            });
        }

        return res.status(200).json({ success: true, data: product });
    } catch (err) {
        console.error('❌ Lỗi getProductById:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server.' });
    }
};

// Khóa tạm sản phẩm khi còn 1 máy và khách thêm vào giỏ hàng
export const lockProductCartController = async (req, res) => {
    try {
        const { productId } = req.params;
        const userId = req.user?.id || req.user?._id;
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để thực hiện.' });
        }
        const result = await productModel.lockProductForCart(productId, userId);
        return res.status(result.statusCode || (result.success ? 200 : 400)).json(result);
    } catch (err) {
        console.error('❌ Lỗi lockProductCartController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi khóa sản phẩm.' });
    }
};

// Mở khóa sản phẩm khi khách xóa khỏi giỏ hàng
export const unlockProductCartController = async (req, res) => {
    try {
        const { productId } = req.params;
        const userId = req.user?.id || req.user?._id;
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để thực hiện.' });
        }
        const result = await productModel.unlockProductFromCart(productId, userId);
        return res.status(200).json(result);
    } catch (err) {
        console.error('❌ Lỗi unlockProductCartController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi mở khóa sản phẩm.' });
    }
};

// Tạo sản phẩm mới (Admin / Warehouse)
export const createProductController = async (req, res) => {
    try {
        const { name, brand, price, stock_quantity, image_url, description, colors, storages } = req.body;

        if (!name || !brand || price === undefined) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng cung cấp đầy đủ tên, thương hiệu và giá sản phẩm.',
            });
        }

        const newProduct = await productModel.createProduct({
            name: name.trim(),
            brand: brand.trim(),
            price: parseFloat(price),
            stock_quantity: parseInt(stock_quantity) || 0,
            image_url: image_url ? image_url.trim() : '',
            description: description ? description.trim() : '',
            colors: colors || null,
            storages: storages || null,
        });

        return res.status(201).json({
            success: true,
            message: 'Thêm sản phẩm mới thành công!',
            data: newProduct,
        });
    } catch (err) {
        console.error('❌ Lỗi createProductController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi máy chủ khi tạo sản phẩm.' });
    }
};

// Cập nhật sản phẩm (Admin / Warehouse)
export const updateProductController = async (req, res) => {
    try {
        const { productId } = req.params;
        const { name, brand, price, stock_quantity, image_url, description, colors, storages } = req.body;

        const updated = await productModel.updateProduct(productId, {
            name: name ? name.trim() : undefined,
            brand: brand ? brand.trim() : undefined,
            price: price !== undefined ? parseFloat(price) : undefined,
            stock_quantity: stock_quantity !== undefined ? parseInt(stock_quantity) : undefined,
            image_url: image_url !== undefined ? image_url.trim() : undefined,
            description: description !== undefined ? description.trim() : undefined,
            colors: colors !== undefined ? colors : undefined,
            storages: storages !== undefined ? storages : undefined,
        });

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sản phẩm để cập nhật.',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Cập nhật thông tin sản phẩm thành công!',
            data: updated,
        });
    } catch (err) {
        console.error('❌ Lỗi updateProductController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi máy chủ khi cập nhật sản phẩm.' });
    }
};

// Xóa sản phẩm (Admin)
export const deleteProductController = async (req, res) => {
    try {
        const { productId } = req.params;
        const deleted = await productModel.deleteProduct(productId);

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy sản phẩm để xóa.',
            });
        }

        return res.status(200).json({
            success: true,
            message: `Đã xóa sản phẩm "${deleted.name}" thành công!`,
            data: deleted,
        });
    } catch (err) {
        console.error('❌ Lỗi deleteProductController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi máy chủ khi xóa sản phẩm.' });
    }
};

