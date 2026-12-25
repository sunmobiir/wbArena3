import { shallowRef } from 'vue'
import type Konva from 'konva'

/** Konva instances shared with export and hit testing */
export const stageRef = shallowRef<Konva.Stage | null>(null)
export const contentLayerRef = shallowRef<Konva.Layer | null>(null)
