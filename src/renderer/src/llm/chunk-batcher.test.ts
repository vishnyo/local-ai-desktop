import { describe, expect, it } from 'vitest'
import { createChunkBatcher } from './chunk-batcher'

/** A scheduler the test runs by hand, standing in for requestAnimationFrame. */
function manualFrames() {
  const queue: (() => void)[] = []
  return {
    schedule: (cb: () => void) => queue.push(cb),
    runFrame: () => queue.splice(0).forEach((cb) => cb()),
    get scheduled() {
      return queue.length
    }
  }
}

describe('createChunkBatcher', () => {
  it('turns 100 chunks in one frame into one flush with the joined text', () => {
    const frames = manualFrames()
    const flushes: [string, string][] = []
    const batcher = createChunkBatcher((id, text) => flushes.push([id, text]), frames.schedule)
    for (let i = 0; i < 100; i++) batcher.push('r1', 'x')
    expect(frames.scheduled).toBe(1)
    expect(flushes).toEqual([])
    frames.runFrame()
    expect(flushes).toEqual([['r1', 'x'.repeat(100)]])
  })

  it('flushNow flushes what is pending, and the scheduled frame then has nothing to do', () => {
    const frames = manualFrames()
    const flushes: [string, string][] = []
    const batcher = createChunkBatcher((id, text) => flushes.push([id, text]), frames.schedule)
    batcher.push('r1', 'a')
    batcher.push('r1', 'b')
    batcher.flushNow()
    frames.runFrame()
    expect(flushes).toEqual([['r1', 'ab']])
  })

  it('does not merge different request ids', () => {
    const frames = manualFrames()
    const flushes: [string, string][] = []
    const batcher = createChunkBatcher((id, text) => flushes.push([id, text]), frames.schedule)
    batcher.push('r1', 'a')
    batcher.push('r2', 'b')
    batcher.push('r1', 'c')
    frames.runFrame()
    expect(flushes).toEqual([
      ['r1', 'ac'],
      ['r2', 'b']
    ])
  })

  it('schedules a new frame for chunks that arrive after a flush', () => {
    const frames = manualFrames()
    const flushes: [string, string][] = []
    const batcher = createChunkBatcher((id, text) => flushes.push([id, text]), frames.schedule)
    batcher.push('r1', 'a')
    frames.runFrame()
    batcher.push('r1', 'b')
    frames.runFrame()
    expect(flushes).toEqual([
      ['r1', 'a'],
      ['r1', 'b']
    ])
  })
})
