// Optional colors a writer can give scenes, purely to organize. They never affect the script
// itself: they are not written to Fountain, Final Draft or the PDF, only kept in the document.
export interface SceneColor { id: string; name: string }
export const SCENE_COLORS: SceneColor[] = [
  { id: 'red', name: 'Red' }, { id: 'orange', name: 'Orange' }, { id: 'green', name: 'Green' },
  { id: 'blue', name: 'Blue' }, { id: 'purple', name: 'Purple' }, { id: 'pink', name: 'Pink' },
];
export const SCENE_COLOR_IDS = SCENE_COLORS.map(c => c.id);
export const isSceneColor = (c: unknown): c is string => typeof c === 'string' && SCENE_COLOR_IDS.includes(c);
