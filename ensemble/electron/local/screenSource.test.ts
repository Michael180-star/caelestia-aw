import { expect, test } from 'vitest'
import { fitInside, focusedOutput } from './screenSource'

test('finds the focused output in hyprctl and swaymsg output', () => {
  expect(focusedOutput(JSON.stringify([{ name: 'DP-1', focused: false }, { name: 'HDMI-A-1', focused: true }]))).toBe('HDMI-A-1')
  expect(focusedOutput(JSON.stringify([{ name: 'eDP-1', focused: false }]))).toBeNull()
  expect(focusedOutput('hyprctl: no instance')).toBeNull()
  expect(focusedOutput('{"name":"DP-1","focused":true}')).toBeNull()
})

test('scales screenshots down to the longest edge and never up', () => {
  expect(fitInside(3840, 2160, 1568)).toEqual({ width: 1568, height: 882 })
  expect(fitInside(1080, 1920, 1568)).toEqual({ width: 882, height: 1568 })
  expect(fitInside(1280, 800, 1568)).toEqual({ width: 1280, height: 800 })
})
