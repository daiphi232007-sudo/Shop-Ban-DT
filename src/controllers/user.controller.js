// ============================================================
//  src/controllers/user.controller.js
//  Quản lý trang cá nhân (Profile), Đổi mật khẩu, Đổi Email
//  và Hộp thư thông báo (Notifications & Admin Replies) - Mongoose MongoDB
// ============================================================

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/user.model.js';
import UserNotification from '../models/notification.model.js';
import SupportContact from '../models/support.model.js';
import {
    sanitizeString,
    isValidEmail,
    isValidVNPhone,
    normalizePhone,
    isValidFullName
} from '../utils/validator.js';

const getUserQuery = (userId) => {
    if (mongoose.Types.ObjectId.isValid(userId)) {
        return { $or: [{ _id: userId }, { id: Number(userId) || -1 }] };
    }
    return { id: Number(userId) || userId };
};

// -----------------------------------------------------------
// 1. GET /api/user/profile
// Lấy thông tin cá nhân của người dùng đang đăng nhập
// -----------------------------------------------------------
export const getProfileController = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findOne(getUserQuery(userId)).lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy người dùng.',
            });
        }

        user.id = user.id || user._id.toString();
        delete user.password_hash;

        return res.status(200).json({
            success: true,
            data: user,
        });
    } catch (err) {
        console.error('❌ Lỗi getProfileController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi tải thông tin cá nhân.',
        });
    }
};

// -----------------------------------------------------------
// 2. PUT /api/user/profile
// Cập nhật thông tin cá nhân & Đổi email
// -----------------------------------------------------------
export const updateProfileController = async (req, res) => {
    try {
        const userId = req.user.id;
        const rawBody = req.body || {};

        const full_name = sanitizeString(rawBody.full_name, 100);
        const email = sanitizeString(rawBody.email, 255).toLowerCase();
        const rawPhone = sanitizeString(rawBody.phone, 20);
        const address = sanitizeString(rawBody.address, 300);

        const errors = {};

        // Validate Họ và tên
        if (!full_name) {
            errors.full_name = 'Họ và tên không được để trống.';
        } else if (!isValidFullName(full_name)) {
            errors.full_name = 'Họ và tên không hợp lệ (tối thiểu 2 từ, chỉ chứa chữ cái tiếng Việt).';
        }

        // Validate Email
        if (!email) {
            errors.email = 'Email không được để trống.';
        } else if (!isValidEmail(email)) {
            errors.email = 'Email không đúng định dạng chuẩn (ví dụ: nguyenvanan@gmail.com).';
        }

        // Validate Phone
        let cleanPhone = '';
        if (rawPhone) {
            if (!isValidVNPhone(rawPhone)) {
                errors.phone = 'Số điện thoại không đúng chuẩn 10 chữ số di động Việt Nam.';
            } else {
                cleanPhone = normalizePhone(rawPhone);
            }
        }

        if (Object.keys(errors).length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Thông tin cập nhật không hợp lệ.',
                errors,
            });
        }

        // Kiểm tra xem email mới có bị trùng với tài khoản khác không
        const existingWithEmail = await User.findOne({
            email,
            $and: [
                { _id: { $ne: mongoose.Types.ObjectId.isValid(userId) ? userId : undefined } },
                { id: { $ne: Number(userId) || -1 } }
            ]
        });

        if (existingWithEmail) {
            return res.status(409).json({
                success: false,
                message: 'Email này đã được sử dụng bởi một tài khoản khác trong hệ thống.',
                errors: { email: 'Email đã tồn tại trên hệ thống.' },
            });
        }

        const updateData = {
            full_name,
            email,
            phone: cleanPhone,
            address,
            updated_at: new Date(),
        };

        const updatedUser = await User.findOneAndUpdate(getUserQuery(userId), updateData, { new: true }).lean();
        if (updatedUser) {
            updatedUser.id = updatedUser.id || updatedUser._id.toString();
            delete updatedUser.password_hash;
        }

        return res.status(200).json({
            success: true,
            message: 'Cập nhật thông tin cá nhân thành công!',
            data: updatedUser,
        });
    } catch (err) {
        console.error('❌ Lỗi updateProfileController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi cập nhật thông tin cá nhân.',
        });
    }
};

// -----------------------------------------------------------
// 3. PUT /api/user/change-password
// Đổi mật khẩu
// -----------------------------------------------------------
export const changePasswordController = async (req, res) => {
    try {
        const userId = req.user.id;
        const { old_password, new_password, confirm_password } = req.body || {};

        const errors = {};

        if (!old_password) {
            errors.old_password = 'Vui lòng nhập mật khẩu hiện tại.';
        }
        if (!new_password) {
            errors.new_password = 'Vui lòng nhập mật khẩu mới.';
        } else if (new_password.length < 6) {
            errors.new_password = 'Mật khẩu mới phải có tối thiểu 6 ký tự.';
        }

        if (confirm_password !== undefined && new_password !== confirm_password) {
            errors.confirm_password = 'Mật khẩu xác nhận không khớp với mật khẩu mới.';
        }

        if (Object.keys(errors).length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Thông tin đổi mật khẩu không hợp lệ.',
                errors,
            });
        }

        const user = await User.findOne(getUserQuery(userId));
        if (!user) {
            return res.status(404).json({ success: false, message: 'Người dùng không tồn tại.' });
        }

        const isMatch = await bcrypt.compare(old_password, user.password_hash);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Mật khẩu hiện tại không chính xác.',
                errors: { old_password: 'Mật khẩu hiện tại không đúng.' },
            });
        }

        const newHash = await bcrypt.hash(new_password, 10);
        user.password_hash = newHash;
        user.updated_at = new Date();
        await user.save();

        // Tạo thông báo vào Hộp thư thông báo
        const notifCount = await UserNotification.countDocuments();
        await UserNotification.create({
            id: notifCount + 1,
            user_id: user.id || user._id.toString(),
            title: 'Bảo mật: Đổi mật khẩu thành công',
            message: 'Mật khẩu tài khoản của bạn đã được thay đổi thành công. Nếu không phải bạn thực hiện, vui lòng liên hệ ngay với CSKH PhiShop.',
            type: 'system',
        });

        return res.status(200).json({
            success: true,
            message: 'Đổi mật khẩu thành công!',
        });
    } catch (err) {
        console.error('❌ Lỗi changePasswordController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi thay đổi mật khẩu.',
        });
    }
};

// -----------------------------------------------------------
// 4. GET /api/user/notifications
// Lấy danh sách Hộp thư / Thông báo & Phản hồi từ Admin
// -----------------------------------------------------------
export const getNotificationsController = async (req, res) => {
    try {
        const userId = req.user.id;
        const q = { $or: [{ user_id: userId }, { user_id: Number(userId) || -1 }, { user_id: String(userId) }] };

        const notifs = await UserNotification.find(q).sort({ created_at: -1 }).lean();
        const unreadCount = notifs.filter(n => !n.is_read).length;

        return res.status(200).json({
            success: true,
            total: notifs.length,
            unread_count: unreadCount,
            data: notifs.map(n => ({ ...n, id: n.id || n._id.toString() })),
        });
    } catch (err) {
        console.error('❌ Lỗi getNotificationsController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi tải hộp thư thông báo.',
        });
    }
};

// -----------------------------------------------------------
// 5. PATCH /api/user/notifications/:id/read
// Đánh dấu 1 thông báo là đã đọc
// -----------------------------------------------------------
export const markNotificationReadController = async (req, res) => {
    try {
        const userId = req.user.id;
        const { id } = req.params;

        let q = { id: Number(id) || -1 };
        if (mongoose.Types.ObjectId.isValid(id)) {
            q = { $or: [{ _id: id }, { id: Number(id) || -1 }] };
        }

        const notif = await UserNotification.findOneAndUpdate(
            q,
            { is_read: true },
            { new: true }
        ).lean();

        if (!notif) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy thông báo hoặc bạn không có quyền thao tác.',
            });
        }

        notif.id = notif.id || notif._id.toString();
        return res.status(200).json({
            success: true,
            message: 'Đã đánh dấu đã đọc.',
            data: notif,
        });
    } catch (err) {
        console.error('❌ Lỗi markNotificationReadController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi cập nhật trạng thái thông báo.',
        });
    }
};

// -----------------------------------------------------------
// 6. PATCH /api/user/notifications/read-all
// Đánh dấu tất cả thông báo là đã đọc
// -----------------------------------------------------------
export const markAllNotificationsReadController = async (req, res) => {
    try {
        const userId = req.user.id;
        const q = { $or: [{ user_id: userId }, { user_id: Number(userId) || -1 }, { user_id: String(userId) }] };

        await UserNotification.updateMany(q, { is_read: true });

        return res.status(200).json({
            success: true,
            message: 'Đã đánh dấu tất cả thông báo là đã đọc.',
        });
    } catch (err) {
        console.error('❌ Lỗi markAllNotificationsReadController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi cập nhật hộp thư.',
        });
    }
};

// -----------------------------------------------------------
// 7. GET /api/user/my-supports
// Lấy danh sách phiếu khiếu nại / yêu cầu hỗ trợ của chính User
// -----------------------------------------------------------
export const getMySupportsController = async (req, res) => {
    try {
        const userId = req.user.id;
        const userEmail = req.user.email;

        const supports = await SupportContact.find({
            $or: [
                { user_id: userId },
                { user_id: Number(userId) || -1 },
                { user_id: String(userId) },
                { email: userEmail.toLowerCase().trim() }
            ]
        }).sort({ created_at: -1 }).lean();

        return res.status(200).json({
            success: true,
            total: supports.length,
            data: supports.map(s => ({ ...s, id: s.id || s._id.toString() })),
        });
    } catch (err) {
        console.error('❌ Lỗi getMySupportsController:', err);
        return res.status(500).json({
            success: false,
            message: 'Lỗi server khi tải danh sách phiếu hỗ trợ.',
        });
    }
};

export default {
    getProfileController,
    updateProfileController,
    changePasswordController,
    getNotificationsController,
    markNotificationReadController,
    markAllNotificationsReadController,
    getMySupportsController,
};
