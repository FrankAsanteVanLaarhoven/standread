import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('stadium renderer cannot trigger Pass or advance football simulation', () => {
  const renderer = readFileSync(new URL('../../components/os/league/play-stadium.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(renderer, /\b(?:deviceInput|stepSimulation|advanceClock)\s*\(|\bsession\s*\.\s*advance\s*\(/,
    'Renderer must only consume snapshots; shared input/clock owns Pass')
})

test('local frame profiler cannot advance simulation or normalize input', () => {
  const profile = readFileSync(new URL('../../components/os/league/play-profile.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(profile, /\b(?:deviceInput|stepSimulation|advanceClock)\s*\(|\bsession\s*\.\s*advance\s*\(/, 'Profiler may only observe rendered state')
})
