// ============================================================
//  src/models/support.model.js
//  Mongoose Schema & Models cho Liên hệ & Hỗ trợ (Support Contacts)
// ============================================================

import mongoose from 'mongoose';

const supportSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    user_id: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        index: true,
    },
    name: {
        type: String,
        required: [true, 'Họ tên không được để trống'],
        trim: true,
    },
    email: {
        type: String,
        required: [true, 'Email không được để trống'],
        trim: true,
        lowercase: true,
    },
    phone: {
        type: String,
        default: '',
        trim: true,
    },
    subject: {
        type: String,
        default: 'Hỗ trợ khách hàng',
        trim: true,
    },
    message: {
        type: String,
        required: [true, 'Nội dung tin nhắn không được để trống'],
    },
    status: {
        type: String,
        enum: ['pending', 'processed'],
        default: 'pending',
        index: true,
    },
    admin_reply: {
        type: String,
        default: null,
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

export const SupportContact = mongoose.models.SupportContact || mongoose.model('SupportContact', supportSchema);
export default SupportContact;
