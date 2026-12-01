// ============================================================
//  src/models/notification.model.js
//  Mongoose Schema & Models cho Thông báo người dùng (User Notifications)
// ============================================================

import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    user_id: {
        type: mongoose.Schema.Types.Mixed,
        required: true,
        index: true,
    },
    title: {
        type: String,
        required: true,
    },
    message: {
        type: String,
        required: true,
    },
    type: {
        type: String,
        default: 'order_status',
    },
    reference_id: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
    },
    is_read: {
        type: Boolean,
        default: false,
        index: true,
    },
    created_at: {
        type: Date,
        default: Date.now,
    },
}, {
    timestamps: { createdAt: 'created_at', updatedAt: false },
    toJSON: {
        virtuals: true,
        transform: (doc, ret) => {
            ret.id = ret.id || ret._id.toString();
            return ret;
        }
    },
    toObject: { virtuals: true }
});

export const UserNotification = mongoose.models.UserNotification || mongoose.model('UserNotification', notificationSchema);
export default UserNotification;
