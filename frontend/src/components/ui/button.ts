// Class recipes shared by <button>, <a> and <Link> so every action looks the same.
const base =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50'

export const buttonClass = {
  primary: `${base} bg-signal text-night hover:bg-[#ff7d33]`,
  dark: `${base} bg-olive text-snow hover:bg-olive-deep`,
  secondary: `${base} border border-line bg-paper text-basalt hover:bg-chalk`,
  ghost: `${base} text-basalt hover:bg-dune/60`,
} as const
