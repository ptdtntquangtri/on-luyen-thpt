# Ôn luyện THPT

Web ôn tập và kiểm tra trực tuyến cho học sinh THPT, theo ba dạng câu hỏi của đề tốt nghiệp: nhiều phương án, đúng/sai, trả lời ngắn.

| Vai trò | Làm được gì |
|---|---|
| Quản trị | Tài khoản (thêm, khóa, nhập Excel), lớp, môn; xem mọi đề và câu hỏi |
| Giáo viên | Ngân hàng câu hỏi, ma trận đề và bốc đề ngẫu nhiên, tạo đề, phát mã/QR, theo dõi trực tiếp, bảng điểm Excel, phân tích câu, đặt lại mật khẩu học sinh |
| Học sinh | Đăng nhập, nhập mã hoặc quét QR, làm bài, xem điểm và lời giải |

## 1. Chạy thử trên máy (không cần đăng ký gì)

Cần [Node.js](https://nodejs.org) bản 22 trở lên.

```
npm install
npm run demo
```

Mở http://localhost:5173. Tài khoản: `admin / admin123`, `giaovien / giaovien123`, `hs01 / hocsinh123`; mã bài `TOAN26`. Dữ liệu mất khi tắt.

## 2. Đưa lên mạng

GitHub Pages chỉ chứa giao diện. Tài khoản, đề thi và bài làm nằm trên [Supabase](https://supabase.com).

### Bước 1. Tạo cơ sở dữ liệu

1. Tạo dự án Supabase mới, chọn vùng Singapore cho gần Việt Nam.
2. Vào **SQL Editor**, dán toàn bộ file `supabase/schema.sql`, bấm **Run**.
3. Mở một truy vấn mới, tạo tài khoản quản trị (tự đặt mật khẩu mạnh):

   ```sql
   select app.create_admin('admin', 'MAT-KHAU-CUA-BAN');
   ```

   Quên mật khẩu quản trị thì chạy lại câu lệnh này với mật khẩu mới.
4. Lấy **Project URL** và **Publishable key** (hoặc khóa `anon` cũ) trong phần cài đặt API của dự án. Tuyệt đối không dùng khóa `secret` hay `service_role`.

### Bước 2. Đưa mã nguồn lên GitHub

1. Tạo kho mới. Với tài khoản GitHub miễn phí, kho phải ở chế độ **Public** thì mới dùng được Pages. Mã nguồn không chứa mật khẩu, đề hay đáp án.
2. Trong kho: **Settings > Secrets and variables > Actions > Variables**, thêm hai biến:
   - `VITE_SUPABASE_URL`: Project URL
   - `VITE_SUPABASE_KEY`: Publishable key
3. **Settings > Pages > Source**: chọn **GitHub Actions**.
4. Cài [Git](https://git-scm.com), rồi chạy trong thư mục dự án:

   ```
   git init -b main
   git add .
   git commit -m "Phien ban dau tien"
   git remote add origin https://github.com/TEN-CUA-BAN/TEN-KHO.git
   git push -u origin main
   ```

Theo dõi ở tab **Actions**. Xong, web chạy tại `https://TEN-CUA-BAN.github.io/TEN-KHO/`. Mỗi lần `git push`, web tự kiểm thử rồi cập nhật.

### Khi nâng cấp phiên bản

Nếu `supabase/schema.sql` thay đổi, hãy chạy lại toàn bộ file này trong SQL Editor **trước**, rồi mới `git push`. File chạy lại được nhiều lần, không mất dữ liệu.

## 3. Tổ chức một bài kiểm tra

1. Quản trị: **Tài khoản > Nhập từ Excel**. Tải danh sách mật khẩu về ngay, vì sau đó không xem lại được.
2. Giáo viên: mục **Chủ đề**, chọn môn và khối, dán danh sách chủ đề (mỗi dòng một chủ đề) hoặc bấm **Nhập từ Excel** để đưa lên chủ đề của nhiều môn, nhiều khối cùng lúc. Sau đó vào **Ngân hàng câu hỏi > Nhập từ Word, Excel**, chọn tệp, kiểm tra phần nhận dạng rồi nhập. Trong cửa sổ nhập có tệp mẫu để tải. Mỗi câu thuộc một bài trong chủ đề; câu cũ chưa xếp bài thì lọc “Chưa xếp bài”, chọn nhiều câu rồi xếp một lần. Cũng ở đó có thể chọn nhiều câu (từng câu, cả trang, tất cả các trang) để xóa hoặc chia sẻ cho giáo viên khác. Thi trực tiếp trên lớp: mở đề thi > **Phát đề > Mở phòng thi**, chiếu mã QR, chờ cả lớp vào rồi bấm **Bắt đầu**; điểm xếp hạng hiện ngay khi các em nộp, cuối giờ vinh danh nhất, nhì, ba. Em nào mất điện, tắt trang hoặc bị thu bài do rời màn hình thì mở lại bài và bấm **Xin vào làm lại**; giáo viên bấm **Cho vào lại** trên màn hình phòng thi, có thể bù giờ; em được bù làm xong mới công bố và vinh danh. Quản trị viên muốn chia sẻ câu của giáo viên thì gửi yêu cầu, giáo viên ra câu đồng ý mới được dùng chung; câu chưa chia sẻ thì quản trị viên cũng không đưa vào đề của mình được.
3. **Đề thi > Tạo đề thi**: chọn câu, lớp, thời gian, rồi **Mở đề**. Hoặc vào **Ma trận đề**, chọn cả chủ đề lớn hoặc từng bài, đặt số câu theo dạng câu và mức độ rồi bấm **Bốc đề**; một ma trận bốc được nhiều đề.
4. Tab **Phát đề > Trình chiếu** để học sinh quét QR.
5. Tab **Theo dõi và điểm** cập nhật mỗi 10 giây. Hết giờ hệ thống tự thu; bấm **Đóng và thu bài** để thu sớm.

Câu Đúng/Sai chấm theo thang của Bộ GD&ĐT: đúng 1, 2, 3, 4 ý được 10%, 25%, 50%, 100% điểm câu. Điểm cuối cùng quy về thang 10.

## 4. Chuẩn bị cho 100 - 200 học sinh cùng lúc

- Bài làm được gom 3 - 6 giây mới gửi một lần, lệch ngẫu nhiên giữa các máy; lúc nộp bài khi hết giờ cũng được dàn ra.
- Mất mạng: bài giữ trên máy học sinh và tự gửi lại khi có mạng.
- `npm test` giả lập 200 học sinh trên PostgreSQL nhúng để kiểm tra tính đúng đắn, **không** đo tốc độ của Supabase. Trước kỳ thi thật hãy cho một, hai lớp làm thử.
- Dự án Supabase miễn phí bị tạm dừng nếu lâu không dùng, và có giới hạn dung lượng truyền tải mỗi tháng. Trước ngày thi hãy vào kiểm tra; với kỳ thi quan trọng nên dùng gói trả phí để có sao lưu.

## 5. Giới hạn cần biết

- Chống gian lận: trộn đề, mỗi học sinh một thiết bị, bắt buộc toàn màn hình, che đề và đếm khi chuyển tab hoặc ứng dụng, tự thu bài khi rời màn hình quá số lần giáo viên đặt, chặn sao chép và in. Trình duyệt không cho trang web khóa máy: iPhone, iPad không bắt buộc được toàn màn hình, và không phát hiện được điện thoại thứ hai hay tài liệu giấy. Vẫn cần giám thị.
- Nhập từ Word (.docx) đọc được chữ, hình, công thức Equation, MathType và Equation 3.0, đáp án gạch chân hoặc tô đỏ. Không đọc được hình vẽ bằng Shapes, công thức hóa học vẽ bằng ChemDraw và tệp .doc cũ; hệ thống sẽ báo những câu này. Mỗi câu lưu một hình, nhiều hình được ghép làm một.
- Nhập từ Excel (.xlsx) không đọc hình ảnh.
- Ra đề từ PDF (**Đề thi > Ra đề từ PDF**): tối đa 40 trang. Web tự nhận “Câu 1”, “Question 1” hoặc “1.”, đề một hoặc hai cột; giáo viên kiểm tra vết cắt, nhập đáp án rồi tạo đề. Đề quét (chỉ có ảnh) phải tự bấm vào đầu từng câu. Phương án nằm trong ảnh nên giữ nguyên thứ tự, chỉ trộn được thứ tự câu. Đề ảnh nặng hơn đề chữ, khoảng vài trăm KB mỗi học sinh.
- Ma trận đề: mỗi câu có một mức độ, kể cả câu Đúng/Sai (mức độ không tính riêng cho từng ý). Chưa có câu tự luận.

## Cấu trúc mã nguồn

```
supabase/schema.sql   Bảng, phân quyền, chấm điểm và toàn bộ API
src/pages/            Các trang; Take.tsx là phòng thi
src/components/       Hiển thị câu hỏi, phiếu trả lời, quét QR
scripts/              Bản chạy thử, dữ liệu mẫu, kiểm thử
.github/workflows/    Tự kiểm thử và triển khai
```
