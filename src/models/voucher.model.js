// ============================================================
//  src/models/voucher.model.js
//  Mongoose Schema & Models cho Mã giảm giá (Vouchers)
// ============================================================

import mongoose from 'mongoose';

const voucherSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    code: {
        type: String,
        required: [true, 'Mã voucher không được để trống'],
        unique: true,
        uppercase: true,
        trim: true,
        index: true,
    },
    title: {
        type: String,
        required: [true, 'Tên voucher không được để trống'],
        trim: true,
    },
    discount_percent: {
        type: Number,
        default: 0,
    },
    discount_amount: {
        type: Number,
        default: 0,
    },
    min_order_amount: {
        type: Number,
        default: 0,
    },
    max_discount: {
        type: Number,
        default: 0,
    },
    usage_limit: {
        type: Number,
        default: 100,
    },
    used_count: {
        type: Number,
        default: 0,
    },
    is_active: {
        type: Boolean,
        default: true,
        index: true,
    },
    expires_at: {
        type: Date,
        default: null,
    },
    created_at: {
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

export const Voucher = mongoose.models.Voucher || mongoose.model('Voucher', voucherSchema);
export default Voucher;
