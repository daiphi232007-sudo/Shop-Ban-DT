// ============================================================
//  src/config/db.js
//  Kết nối đến MongoDB bằng Mongoose (Hỗ trợ Local & Cloud Atlas)
// ============================================================

import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/phi_mobile_shop';

export const connectDB = async () => {
    try {
        const conn = await mongoose.connect(MONGODB_URI, {
            autoIndex: true,
        });
        console.log(`✅ Đã kết nối thành công MongoDB (${conn.connection.host}/${conn.connection.name})!`);
        return conn;
    } catch (err) {
        console.error('❌ Lỗi kết nối MongoDB:', err.message);
        console.error('💡 Vui lòng kiểm tra dịch vụ MongoDB local hoặc đường dẫn MONGODB_URI trong .env');
    }
};

// Khởi chạy kết nối ngay khi nạp module
connectDB();

mongoose.connection.on('disconnected', () => {
    console.warn('⚠️ Mất kết nối đến MongoDB. Đang thử kết nối lại...');
});

export default mongoose;
