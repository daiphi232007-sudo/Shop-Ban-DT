// ============================================================
//  src/models/installment.model.js
//  Mongoose Schema & Models cho Hồ sơ mua trả góp (Installments)
// ============================================================

import mongoose from 'mongoose';

const installmentSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    order_id: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        index: true,
    },
    user_id: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        index: true,
    },
    product_id: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
        index: true,
    },
    product_name: {
        type: String,
        default: '',
    },
    product_price: {
        type: Number,
        default: 0,
    },
    product_image: {
        type: String,
        default: '',
    },
    product_brand: {
        type: String,
        default: '',
    },
    customer_name: {
        type: String,
        required: [true, 'Họ tên không được để trống'],
        trim: true,
    },
    phone: {
        type: String,
        required: [true, 'Số điện thoại không được để trống'],
        trim: true,
    },
    id_card: {
        type: String,
        default: '',
        trim: true,
    },
    address: {
        type: String,
        default: '',
        trim: true,
    },
    method: {
        type: String,
        default: 'finance',
    },
    term_months: {
        type: Number,
        required: true,
    },
    prepaid_percent: {
        type: Number,
        default: 0,
    },
    prepaid_amount: {
        type: Number,
        default: 0,
    },
    monthly_payment: {
        type: Number,
        default: 0,
    },
    total_payment: {
        type: Number,
        default: 0,
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'need_info', 'rejected'],
        default: 'pending',
        index: true,
    },
    admin_notes: {
        type: String,
        default: '',
    },
    contract_number: {
        type: String,
        default: '',
        index: true,
    },
    contract_data: {
        type: mongoose.Schema.Types.Mixed,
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

export const Installment = mongoose.models.Installment || mongoose.model('Installment', installmentSchema);
export default Installment;
