package dev.jbang.site;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.ColorScheme;

import io.quarkiverse.playwright.InjectPlaywright;
import io.quarkiverse.playwright.WithPlaywright;
import io.quarkiverse.roq.testing.RoqAndRoll;
import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;

/**
 * Opens /launch in a real browser that pretends to be different systems
 * and checks which JBang Launch installer the page offers.
 */
@QuarkusTest
@RoqAndRoll
@WithPlaywright
public class LaunchPageDownloadTest {

    static final String RELEASE = "https://github.com/jbangdev/jbang-launch/releases/download/early-access/";

    static final String MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    static final String WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
    static final String LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";
    static final String UBUNTU = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";
    static final String FEDORA = "Mozilla/5.0 (X11; Fedora; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";
    static final String LINUX_ARM = "Mozilla/5.0 (X11; Linux aarch64; rv:132.0) Gecko/20100101 Firefox/132.0";
    static final String ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
    static final String IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

    @InjectPlaywright
    Browser browser;

    @TestHTTPResource("/launch")
    URL launchPage;

    /**
     * A system as the browser reports it. architecture is what Chromium browsers add through
     * navigator.userAgentData; null stands for browsers without it (Safari, Firefox).
     */
    record Visitor(String name, String userAgent, String platform, String architecture, int touchPoints) {
        @Override
        public String toString() {
            return name;
        }
    }

    static Stream<Arguments> visitors() {
        return Stream.of(
                // browsers report every Mac as Intel, so without better information assume Apple Silicon
                Arguments.of(new Visitor("Mac, Safari", MAC, "MacIntel", null, 0), "macOS",
                        List.of("jbang-launch-early-access-osx-aarch64.dmg")),
                Arguments.of(new Visitor("Mac Apple Silicon, Chrome", MAC, "macOS", "arm", 0), "macOS",
                        List.of("jbang-launch-early-access-osx-aarch64.dmg")),
                Arguments.of(new Visitor("Mac Intel, Chrome", MAC, "macOS", "x86", 0), "macOS",
                        List.of("jbang-launch-early-access-osx-x86_64.dmg")),
                Arguments.of(new Visitor("Windows", WINDOWS, "Win32", null, 0), "Windows",
                        List.of("jbang-launch-early-access-windows-x86_64.msi")),
                Arguments.of(new Visitor("Linux, distro unknown", LINUX, "Linux x86_64", null, 0), "Linux",
                        List.of("jbang-launch_early-access-1_amd64.deb", "jbang-launch-early-access-1.x86_64.rpm")),
                Arguments.of(new Visitor("Ubuntu", UBUNTU, "Linux x86_64", null, 0), "Linux",
                        List.of("jbang-launch_early-access-1_amd64.deb")),
                Arguments.of(new Visitor("Fedora", FEDORA, "Linux x86_64", null, 0), "Linux",
                        List.of("jbang-launch-early-access-1.x86_64.rpm")),
                Arguments.of(new Visitor("Linux aarch64", LINUX_ARM, "Linux aarch64", null, 0), "Linux",
                        List.of("jbang-launch_early-access-1_arm64.deb", "jbang-launch-early-access-1.aarch64.rpm")),
                Arguments.of(new Visitor("Linux, Chrome reports arm", LINUX, "Linux", "arm", 0), "Linux",
                        List.of("jbang-launch_early-access-1_arm64.deb", "jbang-launch-early-access-1.aarch64.rpm")),
                // no installer for phones and tablets
                Arguments.of(new Visitor("Android phone", ANDROID, "Linux armv81", null, 5), null, List.of()),
                Arguments.of(new Visitor("iPhone", IPHONE, "iPhone", null, 5), null, List.of()),
                // an iPad asking for the desktop site says it is a Mac, but a Mac has no touch screen
                Arguments.of(new Visitor("iPad as desktop", MAC, "MacIntel", null, 5), null, List.of()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("visitors")
    void offersTheInstallerForTheVisitorsSystem(Visitor visitor, String os, List<String> primaryFiles) {
        try (BrowserContext context = browser.newContext(new Browser.NewContextOptions().setUserAgent(visitor.userAgent()))) {
            context.addInitScript(pretendToBe(visitor));
            Page page = context.newPage();
            page.navigate(launchPage.toString());

            List<String> primary = files(page, "#download-primary a");
            List<String> other = files(page, "#download-other-links a");

            assertEquals(primaryFiles, primary, "primary download buttons");
            String intro = page.textContent("#download-intro");
            if (os != null) {
                assertTrue(intro.contains("for " + os + ":"), intro);
            } else {
                assertTrue(intro.contains("available for macOS, Windows and Linux"), intro);
            }

            // every installer is offered exactly once, whatever was detected
            List<String> all = new ArrayList<>(primary);
            all.addAll(other);
            assertEquals(9, all.size(), all.toString());
            assertEquals(9, new HashSet<>(all).size(), all.toString());

            // with nothing to suggest, the full list is shown right away
            assertEquals(primaryFiles.isEmpty(), page.evaluate("document.getElementById('download-other').open"));
            assertEquals(false, page.evaluate("document.getElementById('download-other').hidden"));
        }
    }

    /**
     * The site has a light and a dark theme, and a button style made for one can be invisible in the other.
     */
    @ParameterizedTest(name = "{0} theme")
    @EnumSource(ColorScheme.class)
    void downloadButtonsAreReadableInEveryTheme(ColorScheme scheme) {
        // NO_PREFERENCE is the light theme too, which is what a browser without a preference gets
        String theme = scheme == ColorScheme.DARK ? "dark" : "light";
        try (BrowserContext context = browser.newContext(
                new Browser.NewContextOptions().setUserAgent(MAC).setColorScheme(scheme))) {
            Page page = context.newPage();
            page.navigate(launchPage.toString());
            assertEquals(theme, page.evaluate("document.documentElement.getAttribute('data-theme')"));

            page.evaluate("document.getElementById('download-other').open = true");
            @SuppressWarnings("unchecked")
            List<String> unreadable = (List<String>) page.evaluate(UNREADABLE_BUTTONS);

            assertEquals(List.of(), unreadable, "buttons with a text contrast below 4.5:1 in the " + theme + " theme");
        }
    }

    /**
     * Lists the buttons whose text has less than the WCAG AA contrast (4.5:1) against what is behind it:
     * the button's own background, or the nearest opaque background of an ancestor.
     */
    private static final String UNREADABLE_BUTTONS = """
            () => {
              const rgb = (c) => c.match(/[\\d.]+/g).map(Number);
              const luminance = (c) => {
                const [r, g, b] = rgb(c).map((v) => {
                  v /= 255;
                  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
                });
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
              };
              const background = (el) => {
                for (let e = el; e; e = e.parentElement) {
                  const c = getComputedStyle(e).backgroundColor;
                  const parts = rgb(c);
                  if (parts.length < 4 || parts[3] > 0.5) return c;
                }
                return 'rgb(255, 255, 255)';
              };
              const unreadable = [];
              for (const a of document.querySelectorAll('#download-primary a, #download-other-links a, #copy-btn')) {
                const text = luminance(getComputedStyle(a).color);
                const bg = luminance(background(a));
                const contrast = (Math.max(text, bg) + 0.05) / (Math.min(text, bg) + 0.05);
                if (contrast < 4.5) unreadable.push(a.textContent + ' (' + contrast.toFixed(1) + ':1)');
              }
              return unreadable;
            }
            """;

    /** File names of the links, after checking that they all point at the early-access release. */
    private static List<String> files(Page page, String selector) {
        List<String> files = new ArrayList<>();
        for (var link : page.locator(selector).all()) {
            String href = link.getAttribute("href");
            assertTrue(href.startsWith(RELEASE), href);
            assertTrue(!link.textContent().isBlank(), "link without a label: " + href);
            files.add(href.substring(RELEASE.length()));
        }
        return files;
    }

    private static String pretendToBe(Visitor v) {
        String userAgentData = v.architecture() == null ? "undefined"
                : "{ platform: '%s', getHighEntropyValues: async () => ({ architecture: '%s' }) }"
                        .formatted(v.platform(), v.architecture());
        return """
                Object.defineProperty(navigator, 'platform', { get: () => '%s' });
                Object.defineProperty(navigator, 'maxTouchPoints', { get: () => %d });
                Object.defineProperty(navigator, 'userAgentData', { get: () => (%s) });
                """.formatted(v.platform(), v.touchPoints(), userAgentData);
    }
}
