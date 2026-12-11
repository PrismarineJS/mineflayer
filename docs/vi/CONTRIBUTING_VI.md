# Đóng góp cho Mineflayer

Mineflayer được phát triển nhờ nhiều người đóng góp. Chúng tôi hoan nghênh báo cáo lỗi, test, tài liệu và pull request.

## Tổ chức issue

Các issue được phân theo ba giai đoạn:

* **Giai đoạn 1:** issue mới, chưa xác định có cần sửa hay không.
* **Giai đoạn 2:** ý tưởng có triển vọng nhưng cần thảo luận thêm.
* **Giai đoạn 3:** yêu cầu đã được mô tả rõ, phần còn lại chủ yếu là lập trình.

## Chạy test

Chạy toàn bộ test:

```bash
npm test
```

Chạy test cho một phiên bản Minecraft:

```bash
npm run mocha_test -- -g "1.20.4"
```

Chạy một test cụ thể:

```bash
npm run mocha_test -- -g "test_name"
```

Test nội bộ dùng máy chủ đơn giản do `node-minecraft-protocol` tạo ra. Test bên ngoài nằm trong `test/externalTests`.

## Báo lỗi

Khi báo lỗi, hãy mô tả:

* Mục tiêu hoặc hành vi bạn muốn thực hiện.
* Mã hoặc bước thao tác đã thử.
* Điều đã xảy ra.
* Điều mong đợi sẽ xảy ra.
* Phiên bản Mineflayer, Node.js và máy chủ Minecraft.

## Gửi pull request

* Giữ thay đổi nhỏ và tập trung vào một vấn đề.
* Thêm test cho thay đổi có thể đo lường.
* Tuân thủ quy ước lint hiện có.
* Cập nhật tài liệu khi API hoặc hành vi thay đổi.
* Kiểm tra thay đổi bằng `npm test` hoặc test nhỏ nhất có thể bao quát.

## Xử lý lỗi

Trong phần lớn trường hợp, Mineflayer không nên làm bot bị crash. Nếu một thao tác thất bại, hãy truyền lỗi theo quy ước callback của Node.js thay vì ném `throw(new Error())` không có kiểm soát.
