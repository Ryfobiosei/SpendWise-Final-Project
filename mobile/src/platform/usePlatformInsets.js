// Mobile web has no native safe-area provider.
export default function usePlatformInsets() {
  return { top: 0, bottom: 0 }
}
