export const FONT_FAMILY = {
  body: 'SpendWiseBody',
  heading: 'SpendWiseHeading',
}

// The same variable fonts are bundled by Vite and Metro. SDK 58 supports their
// weight axes on both native platforms, including the existing 500/600/700 styles.
export const FONT_ASSETS = {
  [FONT_FAMILY.body]: require('../../../shared/fonts/DMSans-Variable.ttf'),
  [FONT_FAMILY.heading]: require('../../../shared/fonts/Sora-Variable.ttf'),
}
