# Mobile platform code

Imports use an unsuffixed name, for example `./platform/PlatformTextInput`. Metro chooses the matching adapter:

- `PlatformTextInput.ios.js` → implementation in `ios/`
- `PlatformTextInput.android.js` → implementation in `android/`
- `PlatformTextInput.js` → generic or mobile-web fallback

Keep adapter files small. Put the actual native implementation in the named platform folder so iOS and Android code can be found without searching the entire project.

Android owns Material navigation, native date/time pickers, ripple behavior, safe-area integration, and Material color roles. iOS owns the Liquid Glass navigation adapters and standard native controls. Product logic shared by both platforms belongs in `features/`, `services/`, or the repository-level `shared/` folder.
