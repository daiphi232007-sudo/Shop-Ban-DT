// ============================================================
//  src/models/order.model.js
//  Mongoose Schema & Models cho Đơn hàng (Orders & Items)
// ============================================================

import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
    product_id: { type: mongoose.Schema.Types.Mixed },
    product_name: { type: String, required: true },
    product_brand: { type: String, default: '' },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    color: { type: String, default: '' },
    storage: { type: String, default: '' },
    image_url: { type: String, default: '' },
}, { _id: false });

const orderSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    order_id: {
        type: Number,
        index: true,
    },
    user_id: {
        type: mongoose.Schema.Types.Mixed,
        index: true,
        default: null,
    },
    customer_name: {
        type: String,
        required: [true, 'Tên người nhận không được để trống'],
        trim: true,
    },
    customer_email: {
        type: String,
        default: '',
        trim: true,
    },
    customer_phone: {
        type: String,
        default: '',
        trim: true,
    },
    shipping_address: {
        type: String,
        required: [true, 'Địa chỉ giao hàng không được để trống'],
        trim: true,
    },
    notes: {
        type: String,
        default: '',
    },
    items: {
        type: [orderItemSchema],
        default: [],
    },
    total_amount: {
        type: Number,
        required: true,
        min: 0,
    },
    discount_amount: {
        type: Number,
        default: 0,
    },
    voucher_code: {
        type: String,
        default: null,
    },
    status: {
        type: String,
        enum: [
            'pending',
            'Chờ xác nhận',
            'Chờ thanh toán',
            'awaiting_payment',
            'awaiting_approval',
            'Chờ duyệt',
            'approved',
            'Đã duyệt',
            'Đã thanh toán',
            'Thanh toán thành công',
            'paid',
            'processing',
            'shipping',
            'completed',
            'cancelled',
            'rejected',
            'need_info'
        ],
        default: 'pending',
        index: true,
    },
    payment_method: {
        type: String,
        default: 'cod',
    },
    payment_status: {
        type: String,
        enum: ['unpaid', 'paid', 'refunded'],
        default: 'unpaid',
    },
    paid_at: {
        type: Date,
        default: null,
    },
    installment_id: {
        type: Number,
        default: null,
        index: true,
    },
    installment_status: {
        type: String,
        default: null,
    },
    contract_number: {
        type: String,
        default: '',
    },
    contract_data: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
    },
    term_months: {
        type: Number,
        default: null,
    },
    monthly_payment: {
        type: Number,
        default: null,
    },
    prepaid_amount: {
        type: Number,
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
            ret.id = ret.id || ret.order_id || ret._id.toString();
            ret.order_id = ret.id;
            return ret;
        }
    },
    toObject: { virtuals: true }
});

export const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);
export default Order;
