# Async code and loops

Many Mineflayer methods return a promise. Check the [API reference](api.md) to see what a method returns. A promise represents the result of an operation: it can fulfill with a value or reject with an error. When one operation needs the result or side effects of another, wait for the first one to finish before starting the next.

The examples below use Node.js file reads so you can try them without a running Minecraft server. Create two text files, `first.txt` and `second.txt`, with different contents in the directory where you run the scripts.

## Run one operation at a time with async/await

```js
const { readFile } = require('node:fs/promises')

const files = ['first.txt', 'second.txt']

async function readInOrder () {
  for (const file of files) {
    const contents = await readFile(file, 'utf8')
    console.log(file, contents.trim())
  }
}

readInOrder().catch(console.error)
```

The second read starts after the first finishes. If a read fails, the loop stops and `.catch()` handles the error. `Array.prototype.forEach()` does not wait for promises returned by async callbacks. Use `for...of` with `await` when the operations need to run in order.

## Chain promises without async/await

You can also chain each step with `.then()`.

```js
const { readFile } = require('node:fs/promises')

const files = ['first.txt', 'second.txt']
let sequence = Promise.resolve()

for (const file of files) {
  sequence = sequence.then(() => readFile(file, 'utf8')).then(contents => {
    console.log(file, contents.trim())
  })
}

sequence.catch(console.error)
```

Returning the read promise from `.then()` makes the following step wait for it.

## Run a callback-based operation in order

Some Node.js APIs and older examples use callbacks. Start the next operation inside the current operation's callback, after checking for an error. A callback is passed to the function; a promise is returned by it. Use the calling convention documented for the function.

```js
const { readFile } = require('node:fs')

const files = ['first.txt', 'second.txt']

function readNext (index) {
  if (index === files.length) return

  const file = files[index]
  readFile(file, 'utf8', (err, contents) => {
    if (err) {
      console.error(err)
      return
    }
    console.log(file, contents.trim())
    readNext(index + 1)
  })
}

readNext(0)
```

## Starting async work from an event

Listeners registered with a Node.js `EventEmitter` can run again before work from a previous event finishes. An event emitter does not wait for a listener's promise. Use `once()` when you need only the first occurrence, and handle any rejection from work started by the listener.
