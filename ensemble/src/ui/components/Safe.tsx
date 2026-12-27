import { Component, type ReactNode } from 'react'

export class Safe extends Component<{ children: ReactNode; fallback: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  render() {
    return this.state.broken ? this.props.fallback : this.props.children
  }
}
