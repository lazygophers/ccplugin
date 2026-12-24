// 手绘线条库只有手绘风用：其余四种风格构建时由 vite.config.ts 指到这里，页面少带约 27 KB。sketchy.tsx 载入时会取一次生成器，给个空的
export default { generator: () => null }
