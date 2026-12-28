# COCOM Job Manager — App giao việc cho member

Cài lên điện thoại như app thật (iPhone & Android). Quản trị giao việc, member tự cập nhật tiến độ.

## 🔑 Đăng nhập quản trị
- Số điện thoại: `admin`
- Mật khẩu: `admin123`

> **Việc đầu tiên:** Đăng nhập → tab **Cá nhân** → **Đổi mật khẩu**.

---

## 📱 Cách cài app lên điện thoại (cho member)

**iPhone:** mở link app bằng **Safari** → nút Chia sẻ (□ với mũi tên ↑) → cuộn xuống chọn **Thêm vào Màn hình chính** → Đăng nhập/Xong.

**Android:** mở link app bằng **Chrome** → menu ⋮ (3 chấm góc phải) → **Thêm vào Màn hình chính** → Thêm.

Sau đó trên màn hình điện thoại có icon COCOM, bấm vào là dùng như app.

---

## 🎯 Cách sử dụng hàng ngày (rất đơn giản)

### Là QUẢN TRỊ (bạn):

1. **Giao việc mới:** bấm nút **+** màu hồng góc phải → điền:
   - Tên công việc (VD: *Dựng video recap dự án X*)
   - Mô tả: dán link file/footage/yêu cầu
   - **Giao cho:** chọn member
   - Hạn chót, ngân sách (nếu có)
   - Bấm **Tạo job** ✅
2. **Theo dõi:** màn hình chính hiện 4 ô: *Chuẩn bị làm / Đang thực hiện / Đã final / Chờ thanh toán*. Bấm vào từng job để xem chi tiết.
3. **Duyệt member mới:** tab **👥 Thành viên** → hàng "Chờ duyệt" → bấm ✓ Duyệt.
4. **Thanh toán:** khi job ở trạng thái *Chờ thanh toán* và bạn đã trả tiền → bấm vào job → đổi trạng thái về *Đã làm* (hoặc xóa job).

### Là MEMBER:

1. Đăng ký (lần đầu) → chờ bạn duyệt.
2. Vào app, thấy job được giao ở tab **Công việc**.
3. Bấm vào job → đọc mô tả/link file → đổi **trạng thái**: Chuẩn bị làm → Đang làm → Đã làm → Chờ thanh toán. Xong!

---

## 🚀 Đưa app lên internet (Render, miễn phí)

1. Tạo tài khoản tại **https://render.com** (đăng nhập bằng Gmail cũng được).
2. Tạo repo trên **github.com** rồi đẩy code lên (cần cài [Git](https://git-scm.com/download/win)):

```powershell
cd C:\Users\ADMIN\Documents\ntv-job-manager
git init
git add .
git commit -m "COCOM Job Manager"
git remote add origin https://github.com/TEN-BAN/cocom-job-manager.git
git push -u origin main
```

3. Trên Render: **New + → Web Service** → chọn repo → điền:
   - **Name:** `cocom-job-manager` → link: `https://cocom-job-manager.onrender.com`
   - **Environment:** Node | **Build Command:** `npm install` | **Start Command:** `npm start`
   - Gói **Free** → **Create Web Service** → chờ 3–5 phút.

4. Gửi link cho member cài theo hướng dẫn ở trên.

---

## ⚠️ Cần biết

- **Gói free Render "ngủ"** sau ~15 phút không ai dùng → lần mở đầu tiên chậm 30–60 giây, sau đó nhanh bình thường.
- **Dữ liệu lưu trên server** — mỗi lần bạn đẩy code mới lên Render, dữ liệu job/member **bị xóa trắng** (free tier không giữ file). Backup định kỳ bằng cách chụp màn hình hoặc chạy local. Muốn giữ vĩnh viễn, nâng cấp sau với Supabase — nhắn mình khi cần.
- Quên mật khẩu admin: xóa file `data/db.json` trên máy và chạy lại → admin về mặc định `admin/admin123`.

---

## Chạy thử trên máy (không cần internet)

```powershell
cd C:\Users\ADMIN\Documents\ntv-job-manager
npm start
```
Mở http://localhost:3000
