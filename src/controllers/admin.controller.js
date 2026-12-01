// ============================================================
//  src/controllers/admin.controller.js
//  Thống kê báo cáo Analytics & Quản lý người dùng, phân quyền (Mongoose MongoDB)
// ============================================================

import mongoose from 'mongoose';
import Order from '../models/order.model.js';
import Installment from '../models/installment.model.js';
import Product from '../models/product.model.js';
import SupportContact from '../models/support.model.js';
import User from '../models/user.model.js';

// -----------------------------------------------------------
//  getAdminStatsController
//  Thống kê tổng quan: Doanh thu, số đơn, tỉ lệ thành công,
//  top điện thoại bán chạy, cảnh báo tồn kho, doanh thu theo ngày
// -----------------------------------------------------------
export const getAdminStatsController = async (req, res) => {
    try {
        // 1. Thống kê đơn hàng và doanh thu
        const totalOrders = await Order.countDocuments();
        const completedOrders = await Order.countDocuments({ status: 'completed' });
        const shippingOrders = await Order.countDocuments({ status: 'shipping' });
        const processingOrders = await Order.countDocuments({ status: 'processing' });
        const pendingOrders = await Order.countDocuments({ status: 'pending' });
        const cancelledOrders = await Order.countDocuments({ status: 'cancelled' });

        const revenueAgg = await Order.aggregate([
            { $match: { status: 'completed' } },
            { $group: { _id: null, total: { $sum: '$total_amount' } } }
        ]);
        const totalRevenue = revenueAgg.length > 0 ? revenueAgg[0].total : 0;

        const orderStats = {
            total_orders: totalOrders,
            completed_orders: completedOrders,
            shipping_orders: shippingOrders,
            processing_orders: processingOrders,
            pending_orders: pendingOrders,
            cancelled_orders: cancelledOrders,
            total_revenue: totalRevenue,
        };

        // 2. Thống kê trả góp
        const totalInstallments = await Installment.countDocuments();
        const pendingInstallments = await Installment.countDocuments({ status: 'pending' });
        const approvedInstallments = await Installment.countDocuments({ status: 'approved' });

        const instStats = {
            total_installments: totalInstallments,
            pending_installments: pendingInstallments,
            approved_installments: approvedInstallments,
        };

        // 3. Thống kê sản phẩm & Cảnh báo tồn kho (<= 10)
        const totalProducts = await Product.countDocuments();
        const lowStockCount = await Product.countDocuments({ stock_quantity: { $gt: 0, $lte: 10 } });
        const outOfStockCount = await Product.countDocuments({ stock_quantity: { $lte: 0 } });

        const prodStats = {
            total_products: totalProducts,
            low_stock_count: lowStockCount,
            out_of_stock_count: outOfStockCount,
        };

        // Danh sách các sản phẩm sắp hết hàng
        const lowStockDocs = await Product.find({ stock_quantity: { $lte: 10 } })
            .sort({ stock_quantity: 1 })
            .limit(10)
            .lean();
        const lowStockProducts = lowStockDocs.map(p => ({
            ...p,
            id: p.id || p._id.toString()
        }));

        // 4. Top 5 sản phẩm bán chạy nhất
        const topAgg = await Order.aggregate([
            { $match: { status: { $ne: 'cancelled' } } },
            { $unwind: '$items' },
            {
                $group: {
                    _id: '$items.product_name',
                    product_id: { $first: '$items.product_id' },
                    name: { $first: '$items.product_name' },
                    price: { $first: '$items.price' },
                    image_url: { $first: '$items.image_url' },
                    total_sold: { $sum: '$items.quantity' },
                    total_sales_amount: { $sum: { $multiply: ['$items.quantity', '$items.price'] } }
                }
            },
            { $sort: { total_sold: -1 } },
            { $limit: 5 }
        ]);

        const topProducts = topAgg.map(t => ({
            id: t.product_id,
            name: t.name,
            brand: 'Điện thoại',
            price: t.price,
            image_url: t.image_url,
            total_sold: t.total_sold,
            total_sales_amount: t.total_sales_amount,
        }));

        // 5. Thống kê doanh thu 7 ngày gần nhất
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        const revAgg = await Order.aggregate([
            { $match: { created_at: { $gte: sevenDaysAgo }, status: { $ne: 'cancelled' } } },
            {
                $group: {
                    _id: { $dateToString: { format: '%d/%m', date: '$created_at' } },
                    daily_revenue: { $sum: '$total_amount' },
                    daily_orders: { $sum: 1 },
                    min_date: { $min: '$created_at' }
                }
            },
            { $sort: { min_date: 1 } }
        ]);

        const revenueByDay = revAgg.map(r => ({
            date_label: r._id,
            daily_revenue: r.daily_revenue,
            daily_orders: r.daily_orders,
        }));

        // 6. Số lượng hỗ trợ CSKH
        const totalContacts = await SupportContact.countDocuments();
        const pendingContacts = await SupportContact.countDocuments({ status: 'pending' });

        const suppStats = {
            total_contacts: totalContacts,
            pending_contacts: pendingContacts,
        };

        const stats = {
            orders: orderStats,
            installments: instStats,
            products: prodStats,
            support: suppStats,
            low_stock_products: lowStockProducts,
            top_products: topProducts,
            revenue_by_day: revenueByDay,
        };

        return res.status(200).json({
            success: true,
            data: stats,
        });
    } catch (err) {
        console.error('❌ Lỗi getAdminStatsController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi tính toán thống kê.' });
    }
};

// -----------------------------------------------------------
//  getUsersController
//  Lấy danh sách người dùng kèm lịch sử tổng quan và vai trò
// -----------------------------------------------------------
export const getUsersController = async (req, res) => {
    try {
        const users = await User.find().sort({ created_at: -1 }).lean();

        // Đếm đơn hàng và chi tiêu cho từng user
        const userList = await Promise.all(users.map(async (u) => {
            const uId = u.id || u._id.toString();
            const orders = await Order.find({
                $or: [{ user_id: uId }, { user_id: u.id }, { user_id: u._id }]
            }).lean();

            const completedSpent = orders
                .filter(o => o.status === 'completed')
                .reduce((sum, o) => sum + (parseFloat(o.total_amount) || 0), 0);

            return {
                id: u.id || u._id.toString(),
                full_name: u.full_name,
                email: u.email,
                role: u.role,
                created_at: u.created_at,
                total_orders: orders.length,
                total_spent: completedSpent,
            };
        }));

        return res.status(200).json({
            success: true,
            total: userList.length,
            data: userList,
        });
    } catch (err) {
        console.error('❌ Lỗi getUsersController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi lấy danh sách người dùng.' });
    }
};

// -----------------------------------------------------------
//  updateUserRoleController
//  Cập nhật phân quyền nhân viên / khách hàng (Chỉ Admin)
// -----------------------------------------------------------
export const updateUserRoleController = async (req, res) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;

        const validRoles = ['admin', 'warehouse', 'sales', 'customer'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({
                success: false,
                message: `Vai trò không hợp lệ. Chỉ chấp nhận: ${validRoles.join(', ')}`,
            });
        }

        if (String(req.user.id) === String(userId) && role !== 'admin') {
            return res.status(400).json({
                success: false,
                message: 'Không thể tự thay đổi vai trò của chính mình.',
            });
        }

        let q = { id: Number(userId) || -1 };
        if (mongoose.Types.ObjectId.isValid(userId)) {
            q = { $or: [{ _id: userId }, { id: Number(userId) || -1 }] };
        }

        const updated = await User.findOneAndUpdate(q, { role }, { new: true }).lean();
        if (!updated) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng này.' });
        }

        return res.status(200).json({
            success: true,
            message: `Cập nhật vai trò thành "${role}" thành công!`,
            data: {
                id: updated.id || updated._id.toString(),
                full_name: updated.full_name,
                email: updated.email,
                role: updated.role,
            },
        });
    } catch (err) {
        console.error('❌ Lỗi updateUserRoleController:', err);
        return res.status(500).json({ success: false, message: 'Lỗi server khi phân quyền.' });
    }
};

export default {
    getAdminStatsController,
    getUsersController,
    updateUserRoleController,
};
