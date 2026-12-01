// ============================================================
//  src/utils/contract.util.js
//  Bộ sinh Hợp đồng Mua bán & Tín dụng Trả góp tự động
//  Tùy biến động 100% theo từng sản phẩm và từng cá nhân khách hàng
// ============================================================

/**
 * Sinh số hợp đồng duy nhất theo format chuẩn thương mại
 */
export function generateContractNumber(orderId, prefix = 'HĐTG') {
    const year = new Date().getFullYear();
    const cleanId = String(orderId || Math.floor(10000 + Math.random() * 90000)).padStart(5, '0');
    return `${prefix}-${year}-${cleanId}`;
}

/**
 * Tạo lịch trả nợ chi tiết từng tháng (Amortization Schedule)
 */
export function generateAmortizationSchedule(principalAmount, totalInterest, termMonths, startFromDate = new Date()) {
    const schedule = [];
    const term = parseInt(termMonths, 10) || 6;
    if (term <= 0) return schedule;

    let remainingPrincipal = principalAmount;
    const principalPerMonth = Math.round(principalAmount / term);
    const interestPerMonth = Math.round(totalInterest / term);

    for (let i = 1; i <= term; i++) {
        const dueDate = new Date(startFromDate);
        dueDate.setMonth(dueDate.getMonth() + i);
        dueDate.setDate(5); // Mặc định kỳ thanh toán là Ngày 05 hàng tháng

        const isLastMonth = (i === term);
        // Tháng cuối cùng làm tròn để bù sai số phân chia số lẻ
        const payPrincipal = isLastMonth ? remainingPrincipal : principalPerMonth;
        const payInterest = isLastMonth ? (totalInterest - interestPerMonth * (term - 1)) : interestPerMonth;
        const totalMonthPay = payPrincipal + payInterest;

        remainingPrincipal = Math.max(0, remainingPrincipal - payPrincipal);

        schedule.push({
            period: i,
            due_date: dueDate.toLocaleDateString('vi-VN'),
            principal: payPrincipal,
            interest: payInterest,
            total_amount: totalMonthPay,
            remaining_principal: remainingPrincipal,
            status: 'chua_thanh_toan'
        });
    }

    return schedule;
}

/**
 * Tự động tạo bản Hợp đồng Trả góp đầy đủ
 */
export function buildInstallmentContract(params = {}) {
    const {
        orderId = Date.now(),
        customer = {},
        items = [],
        plan = {},
        totalAmount = 0
    } = params;

    const safePlan = (plan && typeof plan === 'object' && Object.keys(plan).length > 0) ? plan : {
        term_months: params.term_months || 6,
        prepaid_percent: params.prepaid_percent || 0,
        prepaid_amount: params.prepaid_amount || 0,
        method: params.method || 'finance',
        provider: params.provider || '',
        package_type: params.package_type || 'zero'
    };

    const safeCustomer = (customer && typeof customer === 'object' && Object.keys(customer).length > 0) ? customer : {
        customer_name: params.customer_name || params.full_name || 'Khách hàng',
        phone: params.phone || '',
        email: params.email || 'Chưa cung cấp',
        id_card: params.id_card || '',
        id_card_date: params.id_card_date || '15/08/2022',
        id_card_place: params.id_card_place || 'Cục Cảnh sát QLHC về TTXH',
        birth_date: params.birth_date || '1998-01-01',
        monthly_income: params.monthly_income || '15,000,000 đ',
        address: params.address || params.shipping_address || ''
    };

    const termMonths = parseInt(safePlan.term_months, 10) || 6;
    const prepaidPercent = parseFloat(safePlan.prepaid_percent) || 0;
    const realTotal = parseFloat(totalAmount || params.product_price || params.total_payment) || 0;

    const prepaidAmount = Math.round(realTotal * (prepaidPercent / 100));
    const principalAmount = Math.max(0, realTotal - prepaidAmount);

    const isZeroRate = (safePlan.method === 'credit_card' || safePlan.package_type === 'zero');
    const monthlyRate = isZeroRate ? 0 : 0.0149; // 1.49%/tháng cho gói tiêu chuẩn

    const totalInterest = Math.round(principalAmount * monthlyRate * termMonths);
    const totalPayment = principalAmount + totalInterest;
    const monthlyPayment = termMonths > 0 ? Math.round(totalPayment / termMonths) : 0;

    const now = new Date(params.created_at || Date.now());
    const contractNumber = params.contract_number || generateContractNumber(orderId);
    const schedule = generateAmortizationSchedule(principalAmount, totalInterest, termMonths, now);

    const providerName = safePlan.provider || (safePlan.method === 'credit_card'
        ? 'Tổ chức Thẻ Quốc tế & Ngân hàng liên kết (Visa/Mastercard)'
        : 'Công ty Tài chính TNHH MTV FE Credit / Home Credit');

    // Tạo mã xác thực điện tử OTP giả lập bảo mật
    const otpAuthCode = `OTP-${Math.random().toString(36).substring(2, 8).toUpperCase()}-${Date.now().toString().slice(-4)}`;

    const safeItems = (Array.isArray(items) && items.length > 0) ? items : (
        params.product_name ? [{
            product_id: params.product_id,
            product_name: params.product_name,
            name: params.product_name,
            quantity: 1,
            price: params.product_price || realTotal
        }] : []
    );

    return {
        contract_number: contractNumber,
        created_at: now.toISOString(),
        created_date_formatted: `Ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}`,
        status: 'signed',
        
        // Bên A: Công ty bán lẻ
        party_a: {
            name: 'CÔNG TY CỔ PHẦN CÔNG NGHỆ & BÁN LẺ PHISHOP',
            tax_code: '0317892345',
            representative: 'Quách Đại Phi',
            position: 'Tổng Giám đốc Điều hành',
            address: '123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
            hotline: '1900 8888',
            email: 'hotro@phishop.vn',
            website: 'https://phishop.vn',
            bank_account: '0901234567 - MB Bank (Ngân hàng TMCP Quân Đội)'
        },

        // Bên B: Khách hàng mua trả góp
        party_b: {
            full_name: safeCustomer.customer_name || safeCustomer.full_name || 'Khách hàng PhiShop',
            phone: safeCustomer.phone || '',
            email: safeCustomer.email || 'Chưa cung cấp',
            id_card: safeCustomer.id_card || 'Chưa cung cấp',
            id_card_date: safeCustomer.id_card_date || '15/08/2022',
            id_card_place: safeCustomer.id_card_place || 'Cục Cảnh sát QLHC về TTXH',
            birth_date: safeCustomer.birth_date || '1998-01-01',
            monthly_income: safeCustomer.monthly_income || '15,000,000 đ',
            address: safeCustomer.shipping_address || safeCustomer.address || 'Tại cửa hàng PhiShop'
        },

        // Bên C: Tổ chức tài trợ tín dụng
        party_c: {
            name: providerName,
            method: safePlan.method === 'credit_card' ? 'Trả góp qua Thẻ Tín Dụng' : 'Trả góp qua Công ty Tài chính',
            package_name: isZeroRate ? 'Chương trình Ưu đãi Trả góp 0% Lãi suất' : 'Gói Vay Tiêu Dùng Chuẩn Linh Hoạt'
        },

        // Danh sách sản phẩm
        products: (safeItems || []).map((item, idx) => ({
            stt: idx + 1,
            product_id: item.product_id,
            name: item.product_name || item.name || 'Điện thoại chính hãng',
            color: item.color || '',
            storage: item.storage || '',
            quantity: item.quantity || 1,
            price: parseFloat(item.price || realTotal),
            total: (item.quantity || 1) * parseFloat(item.price || realTotal),
            warranty: '12 tháng chính hãng (1 đổi 1 trong 30 ngày)'
        })),

        // Phương án tài chính
        financial: {
            total_amount: realTotal,
            prepaid_percent: prepaidPercent,
            prepaid_amount: prepaidAmount,
            principal_amount: principalAmount,
            term_months: termMonths,
            monthly_rate_percent: isZeroRate ? 0 : 1.49,
            total_interest: totalInterest,
            total_payment: totalPayment,
            monthly_payment: monthlyPayment,
            first_due_date: schedule[0]?.due_date || 'Ngày 05 tháng tiếp theo',
            monthly_due_day: 5 // Ngày 05 hàng tháng
        },

        // Bảng lịch trả nợ
        schedule: schedule,

        // Điều khoản hợp đồng
        terms: [
            {
                title: 'Điều 1: Đối tượng Hợp đồng và Giao nhận sản phẩm',
                content: 'Bên A cam kết bàn giao cho Bên B đầy đủ các sản phẩm điện thoại di động chính hãng, mới 100%, nguyên hộp, nguyên seal kèm đầy đủ phụ kiện và hóa đơn giá trị gia tăng (VAT) theo danh mục được nêu tại Điều 2 của Hợp đồng này.'
            },
            {
                title: 'Điều 2: Phương thức thanh toán trả góp và Kế hoạch trả nợ',
                content: 'Bên B thanh toán trước cho Bên A số tiền trả trước ngay tại thời điểm xác nhận giao dịch. Số tiền còn lại được tài trợ trả góp theo kỳ hạn đã thỏa thuận. Bên B có nghĩa vụ thanh toán đầy đủ số tiền góp hàng tháng đúng hạn trước hoặc vào Ngày 05 hàng tháng theo Bảng lịch trả nợ đính kèm.'
            },
            {
                title: 'Điều 3: Cam kết bảo hành và Hỗ trợ kỹ thuật',
                content: 'Sản phẩm được bảo hành chính hãng 12 tháng tại các Trung tâm bảo hành ủy quyền trên toàn quốc. Bên A cam kết chính sách 1 đổi 1 trong vòng 30 ngày đầu tiên nếu máy phát sinh lỗi phần cứng từ nhà sản xuất. Hỗ trợ kỹ thuật và phần mềm trọn đời máy.'
            },
            {
                title: 'Điều 4: Quyền tất toán trước hạn và Xử lý chậm trả',
                content: 'Bên B có quyền tất toán toàn bộ hợp đồng trước kỳ hạn bất kỳ lúc nào mà không bị phạt thêm phí vi phạm thời hạn hợp đồng. Trường hợp Bên B chậm thanh toán quá 10 ngày kể từ ngày đến hạn mà không có lý do chính đáng, đơn vị tài trợ có quyền áp dụng lãi suất quá hạn theo đúng quy định pháp luật tín dụng tiêu dùng.'
            },
            {
                title: 'Điều 5: Giá trị pháp lý của Hợp đồng điện tử',
                content: 'Hợp đồng này được xác lập dưới hình thức thông điệp dữ liệu điện tử, có giá trị pháp lý đầy đủ và ràng buộc trách nhiệm hai bên theo quy định của Luật Giao dịch điện tử số 20/2023/QH15 và Bộ luật Dân sự 2015 của nước Cộng hòa Xã hội Chủ nghĩa Việt Nam.'
            }
        ],

        // Xác thực số & Chữ ký
        signatures: {
            party_a: {
                signed: true,
                signer: 'Quách Đại Phi',
                title: 'Tổng Giám Đốc PhiShop',
                signed_time: now.toISOString(),
                stamp: 'CÔNG TY CỔ PHẦN PHISHOP - CHỨNG THƯ SỐ VIETTEL-CA'
            },
            party_b: {
                signed: true,
                signer: safeCustomer.customer_name || safeCustomer.full_name || 'Khách hàng',
                phone: safeCustomer.phone,
                otp_code: otpAuthCode,
                signed_time: now.toISOString()
            }
        }
    };
}
