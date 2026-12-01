// ============================================================
//  database/seed_mongodb.js
//  Script khởi tạo dữ liệu mẫu hoàn chỉnh vào MongoDB
//  (Tài khoản, Sản phẩm 100 máy kèm Màu & Dung lượng, Vouchers, Trả góp, Hỗ trợ)
// ============================================================

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import User from '../src/models/user.model.js';
import Product from '../src/models/product.model.js';
import Order from '../src/models/order.model.js';
import Installment from '../src/models/installment.model.js';
import Voucher from '../src/models/voucher.model.js';
import SupportContact from '../src/models/support.model.js';
import UserNotification from '../src/models/notification.model.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/phi_mobile_shop';

const BRAND_VARIANTS = {
    Apple: {
        colors: [
            { name: "Titan Tự Nhiên", hex: "#8f8a81" },
            { name: "Titan Sa Mạc", hex: "#c4b59f" },
            { name: "Titan Đen", hex: "#2b2b2e" },
            { name: "Titan Trắng", hex: "#f2f2f0" },
            { name: "Xanh Lưu Ly", hex: "#406385" }
        ],
        storages: ["128GB", "256GB", "512GB", "1TB"]
    },
    Samsung: {
        colors: [
            { name: "Xám Titan", hex: "#7c7f84" },
            { name: "Đen Titan", hex: "#1e2022" },
            { name: "Tím Titan", hex: "#7d7189" },
            { name: "Vàng Amber", hex: "#e5d4a4" }
        ],
        storages: ["128GB", "256GB", "512GB", "1TB"]
    },
    Xiaomi: {
        colors: [
            { name: "Đen Nhám", hex: "#1c1d21" },
            { name: "Trắng Sứ", hex: "#f0f1f5" },
            { name: "Xanh Rừng Trúc", hex: "#4a6352" },
            { name: "Bạc Titan", hex: "#a8adb5" }
        ],
        storages: ["256GB", "512GB", "1TB"]
    },
    OPPO: {
        colors: [
            { name: "Hồng Hoàng Hôn", hex: "#e09f9f" },
            { name: "Vàng Hổ Phách", hex: "#d4a76a" },
            { name: "Đen Vũ Trụ", hex: "#1d1e22" },
            { name: "Xanh Băng Tuyết", hex: "#9dc3d4" }
        ],
        storages: ["256GB", "512GB"]
    },
    vivo: {
        colors: [
            { name: "Hổ Phách", hex: "#a6724a" },
            { name: "Bạc Ánh Trăng", hex: "#d6dade" },
            { name: "Đen Huyền Bí", hex: "#1e2023" }
        ],
        storages: ["128GB", "256GB", "512GB"]
    }
};

function parseProductsFromSql(sqlContent) {
    const products = [];
    const regex = /\('([^']+)',\s*'([^']+)',\s*([\d.]+),\s*(\d+),\s*'([^']+)',\s*'([^']+)'\)/g;
    let match;
    let idCounter = 1;

    while ((match = regex.exec(sqlContent)) !== null) {
        const name = match[1];
        const brand = match[2];
        const price = parseFloat(match[3]);
        const stock_quantity = parseInt(match[4], 10);
        const image_url = match[5];
        const description = match[6];

        const brandPreset = BRAND_VARIANTS[brand] || BRAND_VARIANTS.Apple;

        products.push({
            id: idCounter++,
            name,
            brand,
            price,
            stock_quantity,
            image_url,
            description,
            colors: brandPreset.colors,
            storages: brandPreset.storages,
        });
    }

    return products;
}

async function seed() {
    try {
        console.log(`📡 Đang kết nối tới MongoDB: ${MONGODB_URI}...`);
        await mongoose.connect(MONGODB_URI);
        console.log('✅ Kết nối MongoDB thành công!');

        // 1. Dọn dẹp dữ liệu cũ
        console.log('🧹 Đang làm sạch dữ liệu cũ trong MongoDB...');
        await User.deleteMany({});
        await Product.deleteMany({});
        await Order.deleteMany({});
        await Installment.deleteMany({});
        await Voucher.deleteMany({});
        await SupportContact.deleteMany({});
        await UserNotification.deleteMany({});

        // 2. Tạo Tài khoản Người dùng
        console.log('👥 Đang tạo tài khoản người dùng mẫu...');
        // Hash bcrypt cho 'admin123'
        const defaultHash = '$2a$10$uQYHOLuwEBiDXT1QvR/rO.VaV5bIJXAz.NByc/.WLzmHAigfhGwEK';
        const users = [
            {
                id: 1,
                email: 'admin@phishop.com',
                password_hash: defaultHash,
                role: 'admin',
                full_name: 'Quách Đại Phi (Admin)',
                phone: '0901234567',
                address: 'TP. Hồ Chí Minh',
            },
            {
                id: 2,
                email: 'warehouse@phishop.com',
                password_hash: defaultHash,
                role: 'warehouse',
                full_name: 'Nguyễn Văn Kho (Thủ Kho)',
                phone: '0912345678',
                address: 'Kho Tổng Tân Bình, TP.HCM',
            },
            {
                id: 3,
                email: 'sales@phishop.com',
                password_hash: defaultHash,
                role: 'sales',
                full_name: 'Trần Thị Sale (Kinh Doanh)',
                phone: '0987654321',
                address: 'Showroom Quận 1, TP.HCM',
            },
            {
                id: 4,
                email: 'customer@gmail.com',
                password_hash: defaultHash,
                role: 'customer',
                full_name: 'Khách Hàng Mẫu',
                phone: '0933889900',
                address: '123 Nguyễn Huệ, Quận 1, TP.HCM',
            }
        ];
        await User.insertMany(users);
        console.log(`✅ Đã tạo ${users.length} tài khoản thành công!`);

        // 3. Tạo Vouchers khuyến mãi
        console.log('🎟️ Đang tạo mã giảm giá (Vouchers)...');
        const vouchers = [
            {
                id: 1,
                code: 'PHI2026',
                title: 'Ưu đãi khai trương giảm 10%',
                discount_percent: 10,
                discount_amount: 0,
                min_order_amount: 5000000,
                max_discount: 1000000,
                usage_limit: 200,
                used_count: 5,
                is_active: true,
            },
            {
                id: 2,
                code: 'FREESHIP',
                title: 'Miễn phí vận chuyển toàn quốc',
                discount_percent: 0,
                discount_amount: 50000,
                min_order_amount: 2000000,
                max_discount: 50000,
                usage_limit: 500,
                used_count: 12,
                is_active: true,
            },
            {
                id: 3,
                code: 'VIPSHOP',
                title: 'Giảm trực tiếp 500k cho đơn trên 20tr',
                discount_percent: 0,
                discount_amount: 500000,
                min_order_amount: 20000000,
                max_discount: 500000,
                usage_limit: 100,
                used_count: 2,
                is_active: true,
            }
        ];
        await Voucher.insertMany(vouchers);
        console.log(`✅ Đã tạo ${vouchers.length} mã voucher thành công!`);

        // 4. Trích xuất và nạp toàn bộ danh mục điện thoại từ seed_products.sql
        console.log('📱 Đang nạp danh mục điện thoại kèm Màu sắc & Dung lượng...');
        const sqlPath = path.join(__dirname, 'seed_products.sql');
        let products = [];
        if (fs.existsSync(sqlPath)) {
            const sqlContent = fs.readFileSync(sqlPath, 'utf8');
            products = parseProductsFromSql(sqlContent);
        }

        if (products.length === 0) {
            // Dự phòng danh mục nếu không đọc được file sql
            products = [
                {
                    id: 1,
                    name: 'iPhone 16 Pro Max 256GB',
                    brand: 'Apple',
                    price: 36990000,
                    stock_quantity: 50,
                    image_url: '/images/products/apple/1.jpg',
                    description: 'Chip A18 Pro, màn hình 6.9 inch Super Retina XDR 120Hz, camera 48MP zoom 5x, pin 4685mAh, hỗ trợ Apple Intelligence',
                    colors: BRAND_VARIANTS.Apple.colors,
                    storages: BRAND_VARIANTS.Apple.storages
                },
                {
                    id: 21,
                    name: 'Samsung Galaxy S25 Ultra 256GB',
                    brand: 'Samsung',
                    price: 31990000,
                    stock_quantity: 35,
                    image_url: '/images/products/samsung/21.jpg',
                    description: 'Chip Snapdragon 8 Elite, bút S-Pen, màn hình 6.9 inch 120Hz, camera 200MP, Galaxy AI',
                    colors: BRAND_VARIANTS.Samsung.colors,
                    storages: BRAND_VARIANTS.Samsung.storages
                }
            ];
        }

        await Product.insertMany(products);
        console.log(`✅ Đã nạp ${products.length} mẫu điện thoại kèm tùy chọn màu sắc và dung lượng vào MongoDB!`);

        // 5. Tạo hồ sơ trả góp mẫu
        console.log('📄 Đang tạo hồ sơ trả góp mẫu...');
        const installments = [
            {
                id: 1,
                user_id: 4,
                product_id: 1,
                product_name: 'iPhone 16 Pro Max 256GB',
                product_price: 36990000,
                product_image: '/images/products/apple/1.jpg',
                customer_name: 'Nguyễn Văn Minh',
                phone: '0912345678',
                id_card: '079201004567',
                address: '45 Lê Duẩn, Q1, TP.HCM',
                method: 'finance',
                term_months: 6,
                prepaid_percent: 20,
                prepaid_amount: 7398000,
                monthly_payment: 5200000,
                total_payment: 38598000,
                status: 'pending',
                admin_notes: 'Chờ duyệt hồ sơ HD Saison',
            },
            {
                id: 2,
                user_id: 4,
                product_id: 21,
                product_name: 'Samsung Galaxy S25 Ultra 256GB',
                product_price: 31990000,
                product_image: '/images/products/samsung/21.jpg',
                customer_name: 'Trần Thị Mai',
                phone: '0987654321',
                id_card: '079302008912',
                address: '128 Cầu Giấy, Hà Nội',
                method: 'credit_card',
                term_months: 12,
                prepaid_percent: 0,
                prepaid_amount: 0,
                monthly_payment: 2665000,
                total_payment: 31990000,
                status: 'approved',
                admin_notes: 'Đã xác nhận thẻ VPBank',
            }
        ];
        await Installment.insertMany(installments);
        console.log(`✅ Đã tạo ${installments.length} hồ sơ trả góp mẫu!`);

        // 6. Tạo tin nhắn hỗ trợ CSKH mẫu
        console.log('💬 Đang tạo tin nhắn CSKH mẫu...');
        const supports = [
            {
                id: 1,
                user_id: 4,
                name: 'Lê Quốc Bảo',
                email: 'baole@gmail.com',
                phone: '0934112233',
                subject: 'Tư vấn mua trả góp 0%',
                message: 'Shop cho hỏi thẻ tín dụng Techcombank có được trả góp 0% cho iPhone 16 không?',
                status: 'pending',
            },
            {
                id: 2,
                user_id: 4,
                name: 'Phạm Thùy Linh',
                email: 'thuylinh99@yahoo.com',
                phone: '0918889900',
                subject: 'Bảo hành máy',
                message: 'Máy mình mua hôm qua cần hỗ trợ dán màn hình miễn phí.',
                status: 'processed',
                admin_reply: 'Chào bạn, bạn có thể mang máy ghé bất kỳ chi nhánh PhiShop nào để được dán màn hình miễn phí nhé!',
            }
        ];
        await SupportContact.insertMany(supports);
        console.log(`✅ Đã tạo ${supports.length} phiếu khiếu nại/CSKH mẫu!`);

        // 7. Tạo đơn hàng mẫu
        console.log('📦 Đang tạo đơn hàng mẫu...');
        const sampleOrder = {
            id: 1,
            order_id: 1,
            user_id: 4,
            customer_name: 'Khách Hàng Mẫu',
            customer_email: 'customer@gmail.com',
            customer_phone: '0933889900',
            shipping_address: '123 Nguyễn Huệ, Quận 1, TP.HCM',
            notes: 'Giao hàng giờ hành chính',
            total_amount: 36990000,
            status: 'completed',
            payment_method: 'cod',
            payment_status: 'paid',
            items: [
                {
                    product_id: 1,
                    product_name: 'iPhone 16 Pro Max 256GB',
                    price: 36990000,
                    quantity: 1,
                    color: 'Titan Tự Nhiên',
                    storage: '256GB',
                    image_url: '/images/products/apple/1.jpg'
                }
            ]
        };
        await Order.create(sampleOrder);
        console.log('✅ Đã tạo đơn hàng mẫu thành công!');

        // 8. Tạo thông báo mẫu
        await UserNotification.create({
            id: 1,
            user_id: 4,
            title: 'Chào mừng bạn đến với PhiShop!',
            message: 'Chúc mừng bạn đã tạo tài khoản thành công. Tặng bạn mã PHI2026 giảm ngay 10% khi mua điện thoại!',
            type: 'system',
            is_read: false
        });

        console.log('\n🎉 ============================================================');
        console.log('🎉 TẤT CẢ DỮ LIỆU ĐÃ ĐƯỢC SEED THÀNH CÔNG VÀO MONGODB!');
        console.log('🎉 CSDL MongoDB: phi_mobile_shop');
        console.log('🎉 ============================================================\n');

        process.exit(0);
    } catch (err) {
        console.error('❌ Lỗi trong quá trình Seed MongoDB:', err);
        process.exit(1);
    }
}

seed();
