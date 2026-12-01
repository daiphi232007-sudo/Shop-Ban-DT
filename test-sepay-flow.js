import pool from './src/config/db.js';
import * as orderService from './src/services/order.service.js';
import * as sepayService from './src/services/sepay.service.js';

async function testFullSepayFlow() {
    console.log('🚀 --- BẮT ĐẦU TEST TOÀN DIỆN LUỒNG THANH TOÁN SEPAY ---');

    try {
        // 1. Tìm 1 user và 1 sản phẩm có sẵn trong DB để tạo đơn
        const userRes = await pool.query('SELECT id, full_name, email FROM users LIMIT 1');
        const prodRes = await pool.query('SELECT id, name, price, stock_quantity FROM products WHERE stock_quantity > 2 LIMIT 1');

        if (userRes.rows.length === 0 || prodRes.rows.length === 0) {
            throw new Error('Cần ít nhất 1 user và 1 sản phẩm trong DB để test.');
        }

        const user = userRes.rows[0];
        const product = prodRes.rows[0];

        console.log(`👤 User: ${user.full_name} (#${user.id}) | 📱 Sản phẩm: ${product.name} (Kho: ${product.stock_quantity})`);

        // 2. Tạo đơn hàng thanh toán qua SePay QR
        console.log('\n--- BƯỚC 1: TẠO ĐƠN HÀNG VỚI HÌNH THỨC QR (SEPAY) ---');
        const order = await orderService.createOrder({
            userId: user.id,
            customerName: user.full_name,
            phone: '0901234567',
            shippingAddress: '123 Đường Nguyễn Trãi, Quận 1, TP Hồ Chí Minh',
            paymentMethod: 'sepay',
            note: 'Đơn test tự động SePay',
            items: [{ product_id: product.id, quantity: 1 }]
        });

        console.log(`✅ Đã tạo đơn hàng: #${order.id}`);
        console.log(`📋 Trạng thái ban đầu: "${order.status}" (Kỳ vọng: 'Chờ thanh toán')`);
        console.log(`💳 Phương thức: "${order.payment_method}"`);
        console.log(`💰 Tổng tiền: ${order.total_amount} VNĐ`);

        if (order.status !== 'Chờ thanh toán') {
            throw new Error(`FAIL: Trạng thái ban đầu phải là 'Chờ thanh toán', nhưng nhận được: '${order.status}'`);
        }
        console.log('🎉 PASS: Đơn hàng mới không bị nhảy sang "Thành công", đúng trạng thái "Chờ thanh toán"!');

        // 3. Kiểm tra kiểm tra trạng thái thanh toán trước khi chuyển khoản
        const checkBeforeRes = await pool.query('SELECT id, status FROM orders WHERE id = $1', [order.id]);
        const isPaidBefore = checkBeforeRes.rows[0].status === 'Thanh toán thành công';
        console.log(`🔍 Trước khi quét mã: isPaid = ${isPaidBefore} (Kỳ vọng: false)`);
        if (isPaidBefore) {
            throw new Error('FAIL: Đơn hàng đã bị đánh dấu đã thanh toán trước khi nhận tiền!');
        }

        // 4. Kích hoạt Webhook SePay mô phỏng khách hàng quét mã và chuyển tiền thật
        console.log('\n--- BƯỚC 2: SEPAY GỬI WEBHOOK XÁC NHẬN TIỀN ĐÃ VÀO TÀI KHOẢN ---');
        const webhookPayload = {
            id: 888888,
            gateway: 'MBBank',
            transactionDate: new Date().toISOString(),
            accountNumber: '0937869128',
            content: `DH${order.id} chuyen khoan mua dien thoai`,
            description: `SEPAY DH${order.id}`,
            transferType: 'in',
            transferAmount: parseFloat(order.total_amount),
            referenceCode: 'FT240999TEST'
        };

        const webhookResult = await sepayService.processWebhook(webhookPayload);
        console.log('✅ Webhook SePay trả về:', webhookResult);

        // 5. Kiểm tra trạng thái đơn sau khi nhận webhook
        console.log('\n--- BƯỚC 3: KIỂM TRA ĐƠN HÀNG SAU KHI SEPAY XÁC NHẬN ---');
        const checkAfterRes = await pool.query('SELECT id, status, payment_method, note FROM orders WHERE id = $1', [order.id]);
        const updatedOrder = checkAfterRes.rows[0];

        console.log(`📋 Trạng thái sau Webhook: "${updatedOrder.status}" (Kỳ vọng: 'Thanh toán thành công')`);
        console.log(`📝 Ghi chú đối soát SePay:\n${updatedOrder.note}`);

        if (updatedOrder.status !== 'Thanh toán thành công') {
            throw new Error(`FAIL: Sau khi nhận webhook, trạng thái phải là 'Thanh toán thành công', nhưng là '${updatedOrder.status}'`);
        }
        console.log('🎉 PASS: Đơn hàng đã được tự động cập nhật sang "Thanh toán thành công"!');

        // 6. Kiểm tra tính Idempotent (Webhook gửi lại lần 2 không gây lỗi hoặc trừ kho 2 lần)
        console.log('\n--- BƯỚC 4: KIỂM TRA TÍNH IDEMPOTENT (CHỐNG TRÙNG LẶP WEBHOOK) ---');
        const retryResult = await sepayService.processWebhook(webhookPayload);
        console.log('ℹ️ Kết quả khi gửi lại webhook lần 2:', retryResult);
        if (!retryResult.alreadyPaid) {
            throw new Error('FAIL: SePay Service phải nhận diện được đơn đã thanh toán trước đó.');
        }
        console.log('🎉 PASS: Hệ thống chống trùng lặp Webhook hoàn hảo!');

        // 7. Dọn dẹp đơn test
        await pool.query('DELETE FROM order_items WHERE order_id = $1', [order.id]);
        await pool.query('DELETE FROM orders WHERE id = $1', [order.id]);
        // Hoàn lại tồn kho 1 sản phẩm
        await pool.query('UPDATE products SET stock_quantity = stock_quantity + 1 WHERE id = $1', [product.id]);
        console.log('\n🧹 Đã dọn dẹp đơn hàng test thành công.');

        console.log('\n============================================================');
        console.log('🏆 TẤT CẢ CÁC BƯỚC KIỂM THỬ SEPAY ĐỀU VƯỢT QUA 100%! ');
        console.log('============================================================\n');

    } catch (err) {
        console.error('💥 TEST THẤT BẠI:', err);
        process.exit(1);
    } finally {
        await pool.end();
    }
}

testFullSepayFlow();
