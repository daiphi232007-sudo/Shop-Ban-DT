// ============================================================
//  src/models/product.model.js
//  Mongoose Schema & Models cho Sản phẩm điện thoại (Products)
// ============================================================

import mongoose from 'mongoose';

const colorSchema = new mongoose.Schema({
    name: { type: String, required: true },
    hex:  { type: String, required: true },
}, { _id: false });

const productSchema = new mongoose.Schema({
    id: {
        type: Number,
        index: true,
    },
    name: {
        type: String,
        required: [true, 'Tên điện thoại không được để trống'],
        trim: true,
        index: true,
    },
    brand: {
        type: String,
        required: [true, 'Thương hiệu không được để trống'],
        trim: true,
        index: true,
    },
    price: {
        type: Number,
        required: [true, 'Giá bán không được để trống'],
        min: 0,
    },
    stock_quantity: {
        type: Number,
        default: 0,
        min: 0,
    },
    image_url: {
        type: String,
        default: '',
    },
    description: {
        type: String,
        default: '',
    },
    colors: {
        type: [colorSchema],
        default: [],
    },
    storages: {
        type: [mongoose.Schema.Types.Mixed],
        default: ['128GB', '256GB', '512GB'],
    },
    // KHÓA SẢN PHẨM TRONG GIỎ HÀNG (KHI CHỈ CÒN 1 SẢN PHẨM TRONG KHO):
    locked_by: {
        type: mongoose.Schema.Types.Mixed,
        default: null, // userId đang tạm giữ máy
    },
    locked_at: {
        type: Date,
        default: null,
    },
    lock_expires_at: {
        type: Date,
        default: null, // Hạn chót giữ chỗ (mặc định 10 phút)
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

export const Product = mongoose.models.Product || mongoose.model('Product', productSchema);

// -----------------------------------------------------------
//  Helper Functions
// -----------------------------------------------------------

// Tự động dọn dẹp các khóa giữ chỗ đã quá hạn
export const cleanupExpiredLocks = async () => {
    try {
        const now = new Date();
        const res = await Product.updateMany(
            { lock_expires_at: { $ne: null, $lte: now } },
            { $set: { locked_by: null, locked_at: null, lock_expires_at: null } }
        );
        if (res.modifiedCount > 0) {
            console.log(`🔓 [Inventory Lock] Đã tự động giải phóng ${res.modifiedCount} sản phẩm hết hạn giữ chỗ trong giỏ.`);
        }
    } catch (err) {
        console.error('❌ Lỗi cleanupExpiredLocks:', err);
    }
};

// Gắn thêm cờ trạng thái khóa dựa theo người dùng đang xem
export const enrichProductWithLockStatus = (product, currentUserId = null) => {
    if (!product) return null;
    const now = new Date();
    const isLockActive = Boolean(
        product.stock_quantity === 1 &&
        product.locked_by &&
        product.lock_expires_at &&
        new Date(product.lock_expires_at) > now
    );

    let is_locked = false;
    let is_locked_by_me = false;

    if (isLockActive) {
        if (currentUserId && String(product.locked_by) === String(currentUserId)) {
            is_locked_by_me = true;
            is_locked = false; // Người đang giữ thì vẫn được mua
        } else {
            is_locked = true; // Người khác xem thì bị khóa
            is_locked_by_me = false;
        }
    }

    const remainingSec = isLockActive ? Math.max(0, Math.round((new Date(product.lock_expires_at) - now) / 1000)) : 0;

    return {
        ...product,
        id: product.id || product._id?.toString(),
        is_locked,
        is_locked_by_me,
        lock_expires_at: isLockActive ? product.lock_expires_at : null,
        remaining_lock_seconds: remainingSec,
    };
};

// Khóa giữ chỗ sản phẩm khi còn 1 máy và khách thêm vào giỏ hàng
export const lockProductForCart = async (productId, userId, durationMinutes = 10) => {
    await cleanupExpiredLocks();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000);

    let idQuery = { id: Number(productId) || -1 };
    if (mongoose.Types.ObjectId.isValid(productId)) {
        idQuery = { $or: [{ _id: productId }, { id: Number(productId) || -1 }] };
    }

    const currentProd = await Product.findOne(idQuery);
    if (!currentProd) {
        return { success: false, statusCode: 404, message: 'Sản phẩm không tồn tại.' };
    }

    if (currentProd.stock_quantity <= 0) {
        return { success: false, statusCode: 400, message: 'Sản phẩm này đã hết hàng!' };
    }

    // Chỉ khi còn đúng 1 sản phẩm mới khóa độc quyền
    if (currentProd.stock_quantity === 1) {
        // Kiểm tra xem khách khác có đang giữ không
        if (currentProd.locked_by && currentProd.lock_expires_at && new Date(currentProd.lock_expires_at) > now) {
            const isMe = String(currentProd.locked_by) === String(userId);
            if (!isMe) {
                const remainingSec = Math.max(0, Math.round((new Date(currentProd.lock_expires_at) - now) / 1000));
                const remainingMin = Math.ceil(remainingSec / 60);
                return {
                    success: false,
                    statusCode: 409,
                    message: `Chiếc máy cuối cùng đang được giữ trong giỏ hàng của một khách hàng khác (còn khoảng ${remainingMin} phút). Vui lòng quay lại sau nếu khách không thanh toán!`,
                    is_locked: true,
                    lock_expires_at: currentProd.lock_expires_at,
                };
            }
        }

        // Tiến hành Atomic Lock cấp DB
        const updated = await Product.findOneAndUpdate(
            {
                $and: [
                    idQuery,
                    { stock_quantity: 1 },
                    {
                        $or: [
                            { locked_by: null },
                            { lock_expires_at: { $lte: now } },
                            { locked_by: userId },
                            { locked_by: Number(userId) || -1 },
                            { locked_by: String(userId) },
                        ]
                    }
                ]
            },
            {
                $set: {
                    locked_by: userId,
                    locked_at: now,
                    lock_expires_at: expiresAt,
                }
            },
            { new: true }
        );

        if (!updated) {
            return {
                success: false,
                statusCode: 409,
                message: 'Rất tiếc! Chiếc máy cuối cùng vừa được một khách hàng khác đưa vào giỏ hàng và khóa giữ chỗ.',
                is_locked: true,
            };
        }

        return {
            success: true,
            message: `Đã khóa giữ chiếc máy cuối cùng cho bạn trong ${durationMinutes} phút. Vui lòng hoàn tất thanh toán trước khi hết hạn!`,
            product: enrichProductWithLockStatus(updated.toObject(), userId),
            is_locked: false,
            is_locked_by_me: true,
            lock_expires_at: expiresAt,
        };
    }

    // Nếu kho còn từ 2 sản phẩm trở lên
    return {
        success: true,
        message: 'Thêm vào giỏ thành công.',
        product: enrichProductWithLockStatus(currentProd.toObject(), userId),
        is_locked: false,
    };
};

// Mở khóa sản phẩm khi khách xóa khỏi giỏ hàng
export const unlockProductFromCart = async (productId, userId) => {
    let idQuery = { id: Number(productId) || -1 };
    if (mongoose.Types.ObjectId.isValid(productId)) {
        idQuery = { $or: [{ _id: productId }, { id: Number(productId) || -1 }] };
    }

    const updated = await Product.findOneAndUpdate(
        {
            $and: [
                idQuery,
                {
                    $or: [
                        { locked_by: userId },
                        { locked_by: Number(userId) || -1 },
                        { locked_by: String(userId) },
                    ]
                }
            ]
        },
        {
            $set: {
                locked_by: null,
                locked_at: null,
                lock_expires_at: null,
            }
        },
        { new: true }
    );

    return {
        success: true,
        message: 'Đã mở khóa sản phẩm thành công.',
        product: updated ? enrichProductWithLockStatus(updated.toObject(), userId) : null,
    };
};

// Lấy danh sách tất cả sản phẩm
export const getAllProducts = async (currentUserId = null) => {
    await cleanupExpiredLocks();
    const products = await Product.find().sort({ id: -1, created_at: -1 }).lean();
    return products.map(p => enrichProductWithLockStatus(p, currentUserId));
};

// Lấy chi tiết 1 sản phẩm theo id (hỗ trợ cả ObjectId và numeric id)
export const getProductById = async (id, currentUserId = null) => {
    if (!id) return null;
    await cleanupExpiredLocks();
    let query = { id: Number(id) || id };
    if (mongoose.Types.ObjectId.isValid(id)) {
        query = { $or: [{ _id: id }, { id: Number(id) || -1 }] };
    }
    const product = await Product.findOne(query).lean();
    if (!product) return null;
    return enrichProductWithLockStatus(product, currentUserId);
};

// Tạo sản phẩm mới (Admin / Warehouse)
export const createProduct = async ({ name, brand, price, stock_quantity = 0, image_url = '', description = '', colors = null, storages = null }) => {
    let finalColors = colors;
    let finalStorages = storages;
    if (!finalColors) {
        finalColors = [
            { name: "Đen Titanium", hex: "#2b2b2e" },
            { name: "Trắng Titan", hex: "#f2f2f0" },
            { name: "Xanh Tự Nhiên", hex: "#3b4d61" },
            { name: "Vàng Sa Mạc", hex: "#c4b59f" }
        ];
    }
    if (!finalStorages) {
        finalStorages = ["128GB", "256GB", "512GB"];
    }

    // Tự sinh numeric id tiếp theo
    const count = await Product.countDocuments();
    const newId = count + 1;

    const doc = await Product.create({
        id: newId,
        name: name.trim(),
        brand: brand.trim(),
        price: parseFloat(price),
        stock_quantity: parseInt(stock_quantity, 10) || 0,
        image_url: image_url || '',
        description: description || '',
        colors: finalColors,
        storages: finalStorages,
    });

    const obj = doc.toObject();
    obj.id = obj.id || obj._id.toString();
    return obj;
};

// Cập nhật sản phẩm (Admin / Warehouse)
export const updateProduct = async (id, { name, brand, price, stock_quantity, image_url, description, colors, storages }) => {
    let query = { id: Number(id) || id };
    if (mongoose.Types.ObjectId.isValid(id)) {
        query = { $or: [{ _id: id }, { id: Number(id) || -1 }] };
    }

    const updateData = {};
    if (name !== undefined) updateData.name = name.trim();
    if (brand !== undefined) updateData.brand = brand.trim();
    if (price !== undefined) updateData.price = parseFloat(price);
    if (stock_quantity !== undefined) updateData.stock_quantity = parseInt(stock_quantity, 10);
    if (image_url !== undefined) updateData.image_url = image_url;
    if (description !== undefined) updateData.description = description;
    if (colors !== undefined) updateData.colors = colors;
    if (storages !== undefined) updateData.storages = storages;

    const doc = await Product.findOneAndUpdate(query, updateData, { new: true }).lean();
    if (doc) {
        doc.id = doc.id || doc._id.toString();
    }
    return doc;
};

// Xóa sản phẩm (Admin)
export const deleteProduct = async (id) => {
    let query = { id: Number(id) || id };
    if (mongoose.Types.ObjectId.isValid(id)) {
        query = { $or: [{ _id: id }, { id: Number(id) || -1 }] };
    }
    const doc = await Product.findOneAndDelete(query).lean();
    if (doc) {
        doc.id = doc.id || doc._id.toString();
    }
    return doc;
};

export default Product;
