# Câu hỏi thường gặp

Tài liệu này trả lời một số vấn đề thường gặp khi sử dụng Mineflayer.

### Bot gặp lỗi khi kết nối với máy chủ Minecraft

Kiểm tra máy chủ có đang chạy một phiên bản Minecraft được Mineflayer hỗ trợ hay không. Nếu không chỉ định `version`, thư viện sẽ thử phát hiện phiên bản máy chủ tự động.

### Không đăng nhập được bằng tài khoản Microsoft

Đảm bảo email trong tùy chọn `username` của `createBot` có thể đăng nhập vào Minecraft bằng nút **Đăng nhập bằng Microsoft**.

Trong `createBot`, hãy đặt:

```js
auth: 'microsoft'
```

Nếu nhận được lỗi thông tin đăng nhập không hợp lệ, hãy thử bỏ trường `password` khỏi tùy chọn `createBot`.

### Làm thế nào để ẩn lỗi?

Sử dụng `hideErrors: true` trong tùy chọn `createBot`, hoặc lắng nghe trực tiếp:

```js
client.on('error', () => {})
client.on('end', () => {})
```

### Không nhận được sự kiện chat trên máy chủ tùy chỉnh

Plugin và định dạng chat của máy chủ có thể khác nhau. Hãy chuyển tin nhắn bằng một biểu thức chính quy hoặc trình phân tích riêng, rồi tham khảo ví dụ [chat_parsing.js](https://github.com/PrismarineJS/mineflayer/blob/master/examples/chat_parsing.js).

### Làm thế nào để gửi lệnh?

Dùng `bot.chat()`:

```js
bot.chat('/give @p diamond')
```

### Làm thế nào để kiểm tra các packet gửi hoặc nhận?

Bật chế độ debug bằng biến môi trường `DEBUG`, ví dụ:

```bash
DEBUG="minecraft-protocol" node your-script.js
```

### Bot bị ngắt kết nối khi máy chủ chậm

Hãy tăng tùy chọn `checkTimeoutInterval` trong `createBot`:

```js
checkTimeoutInterval: 300 * 1000
```

Nếu vẫn bị ngắt kết nối, có thể dùng cơ chế kết nối lại như ví dụ `reconnector.js`.

### Bot không thể đặt hoặc phá khối hoặc mở rương

Đảm bảo bot đã phát sinh sự kiện `spawn`, đang đứng trong phạm vi tương tác và không bị giao diện hay thực thể che khuất. Một số plugin máy chủ cần quyền hoặc định dạng tương tác riêng.
