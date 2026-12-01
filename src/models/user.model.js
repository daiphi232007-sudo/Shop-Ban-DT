// ============================================================
//  src/models/user.model.js
//  Mongoose Schema & Models cho Người dùng (Users)
// ============================================================

import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    email: {
        type: String,
        required: [true, 'Email không được để trống'],
        unique: true,
        lowercase: true,
        trim: true,
        index: true,
    },
    password_hash: {
        type: String,
        required: [true, 'Mật khẩu hash không được để trống'],
    },
    role: {
        type: String,
        enum: ['admin', 'customer', 'warehouse', 'sales'],
        default: 'customer',
        index: true,
    },
    full_name: {
        type: String,
        required: [true, 'Họ tên không được để trống'],
        trim: true,
    },
    phone: {
        type: String,
        default: '',
        trim: true,
    },
    address: {
        type: String,
        default: '',
        trim: true,
    },
    created_at: {
        type: Date,
        default: Date.now,
    },
    updated_at: {
        type: Date,
        default: Date.now,
    },
}, {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: {
        virtuals: true,
        transform: (doc, ret) => {
            ret.id = ret.id || ret._id.toString();
            return ret;
        }
    },
    toObject: { virtuals: true }
});

export const User = mongoose.models.User || mongoose.model('User', userSchema);

// -----------------------------------------------------------
//  Helper Functions
// -----------------------------------------------------------

// Tìm user theo email (dùng khi đăng nhập, đăng ký)
export const findUserByEmail = async (email) => {
    if (!email) return null;
    const user = await User.findOne({ email: email.toLowerCase().trim() }).lean();
    if (user) {
        user.id = user.id || user._id.toString();
    }
    return user;
};

// Tìm user theo id (hỗ trợ cả ObjectId và numeric id)
export const findUserById = async (id) => {
    if (!id) return null;
    let query = { id: id };
    if (mongoose.Types.ObjectId.isValid(id)) {
        query = { $or: [{ _id: id }, { id: id }] };
    }
    const user = await User.findOne(query).lean();
    if (user) {
        user.id = user.id || user._id.toString();
    }
    return user;
};

// Tạo user mới (dùng khi đăng ký)
export const createUser = async ({ email, passwordHash, fullName, role = 'customer', phone = '', address = '' }) => {
    // Tự sinh numeric id tiếp theo
    const count = await User.countDocuments();
    const newId = count + 1;

    const user = await User.create({
        id: newId,
        email: email.toLowerCase().trim(),
        password_hash: passwordHash,
        full_name: fullName.trim(),
        role,
        phone,
        address,
    });

    const userObj = user.toObject();
    userObj.id = userObj.id || userObj._id.toString();
    return userObj;
};

export default User;
