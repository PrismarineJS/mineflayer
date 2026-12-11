# Mineflayer

[![Phiên bản NPM](https://img.shields.io/npm/v/mineflayer.svg?color=success&label=npm%20package&logo=npm)](https://www.npmjs.com/package/mineflayer)
[![Trạng thái build](https://img.shields.io/github/actions/workflow/status/PrismarineJS/mineflayer/ci.yml.svg?label=CI&logo=github&logoColor=lightgrey)](https://github.com/PrismarineJS/mineflayer/actions?query=workflow%3A%22CI%22)
[![Discord chính thức](https://img.shields.io/static/v1.svg?label=OFFICIAL&message=DISCORD&color=blue&logo=discord&style=for-the-badge)](https://discord.gg/GsEFRM8)

| <sub>EN</sub> [English](../README.md) | <sub>RU</sub> [русский](../ru/README_RU.md) | <sub>ES</sub> [Español](../es/README_ES.md) | <sub>FR</sub> [Français](../fr/README_FR.md) | <sub>TR</sub> [Türkçe](../tr/README_TR.md) | <sub>ZH</sub> [中文](../zh/README_ZH_CN.md) | <sub>BR</sub> [Português](../br/README_BR.md) | <sub>VI</sub> [Tiếng Việt](README_VI.md) |
|-------------------------|----------------------------|----------------------------|----------------------------|----------------------------|-------------------------|--------------------|----------------------------|

Tạo bot Minecraft bằng một [API](api_vi.md) JavaScript mạnh mẽ, ổn định và ở mức trừu tượng cao. API này cũng có thể được sử dụng từ Python.

Nếu bạn mới sử dụng Node.js, hãy bắt đầu với [hướng dẫn](tutorial_vi.md). Nếu đã biết Python, hãy xem các [ví dụ Python](https://github.com/PrismarineJS/mineflayer/tree/master/examples/python).

## Tính năng

* Hỗ trợ Minecraft 1.8 đến 26.1.
* Nhận biết và theo dõi thực thể.
* Nhận biết khối trong thế giới và tìm khối trong thời gian ngắn.
* Vật lý và di chuyển, xử lý các bounding box.
* Tấn công thực thể và sử dụng phương tiện.
* Quản lý kho đồ.
* Chế tạo, tương tác rương, dispenser và bàn phù phép.
* Đào và xây dựng.
* Biết máu, thời tiết và các trạng thái khác của bot.
* Kích hoạt khối và sử dụng vật phẩm.
* Gửi và nhận tin nhắn chat.

### Lộ trình

Xem [trang dự án hiện tại của Prismarine](https://github.com/PrismarineJS/mineflayer/wiki/Big-Prismarine-projects) để biết mục tiêu phát triển.

## Cài đặt

Trước tiên, cài Node.js >= 18 từ [nodejs.org](https://nodejs.org/), sau đó chạy:

```bash
npm install mineflayer
```

Để cập nhật mineflayer và các gói phụ thuộc:

```bash
npm update
```

## Tài liệu

| Liên kết | Mô tả |
|---|---|
| [Hướng dẫn](tutorial_vi.md) | Bắt đầu với Node.js và mineflayer |
| [FAQ](FAQ_VI.md) | Câu hỏi thường gặp |
| **[API](api_vi.md)** | Tham chiếu API |
| [API chưa ổn định](unstable_api_vi.md) | Các API có thể thay đổi |
| [Lịch sử](../history.md) | Nhật ký thay đổi |
| [Các ví dụ](https://github.com/PrismarineJS/mineflayer/tree/master/examples) | Xem tất cả ví dụ mineflayer |

## Đóng góp

Hãy đọc [CONTRIBUTING_VI.md](CONTRIBUTING_VI.md) và [prismarine-contribute](https://github.com/PrismarineJS/prismarine-contribute).

## Sử dụng

Nếu không chỉ định phiên bản, mineflayer sẽ tự phát hiện phiên bản của máy chủ. Nếu không chỉ định auth, chế độ xác thực sẽ được đoán tự động.

```js
const mineflayer = require('mineflayer')

const bot = mineflayer.createBot({
  host: 'localhost', // địa chỉ IP máy chủ Minecraft
  username: 'Bot', // tên người dùng khi server ở chế độ offline
  auth: 'microsoft' // dùng 'offline' cho máy chủ offline
  // port: 25565, // bỏ comment nếu máy chủ không dùng cổng mặc định
  // version: false, // chỉ đặt nếu cần một phiên bản hoặc snapshot cụ thể
})

bot.on('chat', (username, message) => {
  if (username === bot.username) return
  bot.chat(message)
})

bot.on('kicked', console.log)
bot.on('error', console.log)
```

Nếu `auth` được đặt là `microsoft`, bạn sẽ được yêu cầu đăng nhập tại microsoft.com bằng mã trong trình duyệt. Sau khi đăng nhập, bot sẽ tự lấy và lưu token xác thực để lần sau không phải đăng nhập lại.

Để đổi tài khoản, hãy cập nhật `username`. Theo mặc định, token được lưu trong thư mục `.minecraft` của người dùng; nếu truyền `profilesFolder`, token sẽ được lưu tại thư mục đó.

### Xem bot hoạt động trong trình duyệt

Dự án [prismarine-viewer](https://github.com/PrismarineJS/prismarine-viewer) cho phép xem thế giới mà bot đang tương tác ngay trong trình duyệt.

```bash
npm install prismarine-viewer
```

```js
const { mineflayer: mineflayerViewer } = require('prismarine-viewer')

bot.once('spawn', () => {
  mineflayerViewer(bot, { port: 3007, firstPerson: true })
})
```

### Các ví dụ khác

| Ví dụ | Mô tả |
|---|---|
| [viewer](https://github.com/PrismarineJS/mineflayer/tree/master/examples/viewer) | Hiển thị góc nhìn của bot trên trình duyệt |
| [pathfinder](https://github.com/PrismarineJS/mineflayer/tree/master/examples/pathfinder) | Tự động di chuyển bot đến một vị trí |
| [chest](https://github.com/PrismarineJS/mineflayer/blob/master/examples/chest.js) | Tương tác rương, lò, dispenser và bàn phù phép |
| [digger](https://github.com/PrismarineJS/mineflayer/blob/master/examples/digger.js) | Tạo bot đơn giản biết đào khối |
| [discord](https://github.com/PrismarineJS/mineflayer/blob/master/examples/discord.js) | Kết nối bot với Discord |
| [jumper](https://github.com/PrismarineJS/mineflayer/blob/master/examples/jumper.js) | Di chuyển, nhảy, lái phương tiện và tấn công thực thể |
| [guard](https://github.com/PrismarineJS/mineflayer/blob/master/examples/guard.js) | Bảo vệ một khu vực khỏi mob gần đó |

Xem thêm trong thư mục [examples](https://github.com/PrismarineJS/mineflayer/tree/master/examples).

## Gỡ lỗi

Bật log giao thức bằng biến môi trường `DEBUG`:

```bash
DEBUG="minecraft-protocol" node your-script.js
```

Trên Windows:

```powershell
set DEBUG=minecraft-protocol
node your-script.js
```

## Plugin bên thứ ba

Mineflayer hỗ trợ plugin để bổ sung các API cấp cao. Các plugin phổ biến gồm:

* [pathfinder](https://github.com/Karang/mineflayer-pathfinder) - tìm đường A* nâng cao
* [prismarine-viewer](https://github.com/PrismarineJS/prismarine-viewer) - xem chunk trong trình duyệt
* [web-inventory](https://github.com/ImHarvol/mineflayer-web-inventory) - xem kho đồ trên web
* [statemachine](https://github.com/PrismarineJS/mineflayer-statemachine) - máy trạng thái cho hành vi bot phức tạp
* [Armor Manager](https://github.com/G07cha/MineflayerArmorManager) - quản lý giáp tự động
* [PVP](https://github.com/PrismarineJS/mineflayer-pvp) - API cơ bản cho PVP và PVE

## Kiểm tra

Chạy toàn bộ test:

```bash
npm test
```

Chạy test của một phiên bản Minecraft:

```bash
npm run mocha_test -- -g <version>
```

Chạy một test cụ thể:

```bash
npm run mocha_test -- -g <test_name>
```

## Giấy phép

[MIT](/LICENSE)
