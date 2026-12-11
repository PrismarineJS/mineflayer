# Hướng dẫn Mineflayer

Hướng dẫn này giúp bạn tạo bot Minecraft đầu tiên bằng Node.js.

## Chuẩn bị

Cài Node.js 18 trở lên, sau đó tạo thư mục dự án và cài Mineflayer:

```bash
mkdir my-mineflayer-bot
cd my-mineflayer-bot
npm init -y
npm install mineflayer
```

Tạo tệp `index.js`:

```js
const mineflayer = require('mineflayer')

const bot = mineflayer.createBot({
  host: 'localhost',
  port: 25565,
  username: 'Bot',
  auth: 'offline'
})

bot.on('spawn', () => {
  console.log('Bot đã vào máy chủ')
})

bot.on('chat', (username, message) => {
  if (username === bot.username) return
  bot.chat(`Xin chào ${username}! Bạn vừa nói: ${message}`)
})

bot.on('kicked', console.log)
bot.on('error', console.log)
```

Chạy bot:

```bash
node index.js
```

Khởi động máy chủ Minecraft local hoặc thay `host` bằng địa chỉ máy chủ muốn kết nối.

## Một vài thao tác cơ bản

```js
bot.chat('Xin chào')
console.log(bot.health)
console.log(bot.position)

bot.on('playerCollect', (collector, collected) => {
  console.log(`${collector.username} đã nhặt vật phẩm`)
})
```

Xem [tài liệu API bằng tiếng Anh](../api.md) để tìm đầy đủ các sự kiện, phương thức và plugin.
