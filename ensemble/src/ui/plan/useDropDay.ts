import { useState, type DragEvent } from 'react'
import { findPlan } from '../../core/plan/actions'
import { useMoves } from './useMoves'

const TYPE = 'application/x-ensemble-plan'
const ours = (e: DragEvent) => e.dataTransfer.types.includes(TYPE)

export const dragItem = (id: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.dataTransfer.setData(TYPE, id)
    e.dataTransfer.effectAllowed = 'move'
  },
})

export function useDropDay(day: string | null, today: string) {
  const { move } = useMoves(today)
  const [over, setOver] = useState(false)
  if (day && day < today) return { over: false, drop: {} }
  const drop = {
    onDragOver: (e: DragEvent) => {
      if (!ours(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      if (!ours(e)) return
      e.preventDefault()
      setOver(false)
      const item = findPlan(e.dataTransfer.getData(TYPE))
      if (item) move(item, day)
    },
  }
  return { over, drop }
}
