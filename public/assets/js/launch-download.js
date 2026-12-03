// Picks the JBang Launch installer for the visitor's system. Used by /launch.
(function () {
  const BASE = 'https://github.com/jbangdev/jbang-launch/releases/download/early-access/';

  const link = (label, file) => ({ label, url: BASE + file });
  const INSTALLERS = {
    macArm: [
      link('macOS Apple Silicon (DMG)', 'jbang-launch-early-access-osx-aarch64.dmg'),
      link('macOS Apple Silicon (PKG)', 'jbang-launch-early-access-osx-aarch64.pkg'),
    ],
    macIntel: [
      link('macOS Intel (DMG)', 'jbang-launch-early-access-osx-x86_64.dmg'),
      link('macOS Intel (PKG)', 'jbang-launch-early-access-osx-x86_64.pkg'),
    ],
    windows: [link('Windows (MSI)', 'jbang-launch-early-access-windows-x86_64.msi')],
    linuxX64: [
      link('Linux x86_64 (DEB)', 'jbang-launch_early-access-1_amd64.deb'),
      link('Linux x86_64 (RPM)', 'jbang-launch-early-access-1.x86_64.rpm'),
    ],
    linuxArm: [
      link('Linux aarch64 (DEB)', 'jbang-launch_early-access-1_arm64.deb'),
      link('Linux aarch64 (RPM)', 'jbang-launch-early-access-1.aarch64.rpm'),
    ],
  };
  const ALL = Object.values(INSTALLERS).flat();

  /**
   * @param {{userAgent?: string, platform?: string, architecture?: string, maxTouchPoints?: number}} system
   *        userAgent and platform as reported by navigator; architecture ("arm" or "x86") from
   *        navigator.userAgentData.getHighEntropyValues where the browser has it
   * @returns {{os: string|null, primary: {label: string, url: string}[], other: {label: string, url: string}[]}}
   *          primary is empty when the system is unknown or has no installer (phones, tablets)
   */
  function pickJBangLaunchDownloads(system) {
    const ua = (system && system.userAgent) || '';
    const platform = (system && system.platform) || '';
    const arch = (system && system.architecture) || '';
    const touch = (system && system.maxTouchPoints) || 0;

    let os = null;
    let primary = [];
    if (/Android|iPhone|iPad|iPod/i.test(ua)) {
      // no installer for phones and tablets
    } else if (/Mac/i.test(platform) || /Macintosh|Mac OS X/i.test(ua)) {
      // an iPad asking for the desktop site says it is a Mac, but a Mac has no touch screen
      if (touch <= 1) {
        os = 'macOS';
        // Browsers report every Mac as Intel, so without better information assume Apple Silicon
        primary = [(arch === 'x86' ? INSTALLERS.macIntel : INSTALLERS.macArm)[0]];
      }
    } else if (/Win/i.test(platform) || /Windows/i.test(ua)) {
      os = 'Windows';
      primary = INSTALLERS.windows;
    } else if (/Linux/i.test(platform) || /Linux|X11/i.test(ua)) {
      os = 'Linux';
      const arm = arch ? arch === 'arm' : /aarch64|arm64/i.test(ua + ' ' + platform);
      const [deb, rpm] = arm ? INSTALLERS.linuxArm : INSTALLERS.linuxX64;
      if (/Ubuntu|Debian|Mint/i.test(ua)) {
        primary = [deb];
      } else if (/Fedora|Red Hat|CentOS|SUSE/i.test(ua)) {
        primary = [rpm];
      } else {
        primary = [deb, rpm];
      }
    }

    return { os, primary, other: ALL.filter((l) => !primary.includes(l)) };
  }

  window.pickJBangLaunchDownloads = pickJBangLaunchDownloads;
})();
