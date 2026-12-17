// npm run dev: the GenCenter server (5180) and Vite with hot reload (5173) together.
// Open http://localhost:5173 while developing; Vite forwards API calls to the server.
import { spawn } from 'node:child_process'

const procs = [
  spawn(process.execPath, ['--watch', 'server/index.mjs'], { stdio: 'inherit' }),
  spawn('npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' }),
]
const stop = () => procs.forEach((p) => p.kill('SIGTERM'))
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
procs.forEach((p) => p.on('exit', (code) => { stop(); process.exitCode = code ?? 0 }))
