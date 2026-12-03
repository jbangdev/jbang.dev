package dev.jbang.site;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.WaitUntilState;

import io.quarkiverse.playwright.InjectPlaywright;
import io.quarkiverse.playwright.WithPlaywright;
import io.quarkiverse.roq.testing.RoqAndRoll;
import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;

/**
 * Opens /launch?uri=jbang://... in a real browser and checks the command the page tells the visitor
 * to run by hand. It has to be the command JBang Launch would run for that URL (UrlConverter in jbang-launch).
 */
@QuarkusTest
@RoqAndRoll
@WithPlaywright
public class LaunchPageCommandTest {

    @InjectPlaywright
    Browser browser;

    @TestHTTPResource("/launch")
    URL launchPage;

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            jbang:///run/hello.java                         | jbang run hello.java
            jbang:///version                                | jbang version
            # every path segment is one argument
            jbang:///run/hello.java/arg1/arg2               | jbang run hello.java arg1 arg2
            jbang:///--java/21+/run/hello.java              | jbang --java 21+ run hello.java
            # segments are percent-decoded, and quoted when they need it
            jbang:///run/Hello%20World.java                 | jbang run "Hello World.java"
            jbang:///run/github:x%2Fy                       | jbang run github:x/y
            jbang:///run/100%25/caf%C3%A9                    | jbang run 100% café
            jbang:///run/say%20%22hi%22/it's                | jbang run "say \\"hi\\"" "it's"
            # without the third slash the first argument sits where a host would
            jbang://run/hello.java                          | jbang run hello.java
            jbang://run                                     | jbang run
            # a single trailing slash is ignored, an empty argument is written as //
            jbang:///run/hello.java/                        | jbang run hello.java
            jbang:///run/hello.java//                       | jbang run hello.java ""
            # the path is not normalised: . and .. are arguments like any other
            jbang:///run/../x/./y                           | jbang run .. x . y
            # a query and a fragment are not part of the command; a ? or # in an argument is encoded
            jbang:///run/hello.java?x=1#top                 | jbang run hello.java
            jbang:///run/what%3F/%23tag                     | jbang run what? #tag
            # what cannot be converted is shown as it is
            jbang:///run/100%                               | jbang:///run/100%
            """)
    void showsTheCommandForTheUrl(String jbangUri, String command) {
        try (BrowserContext context = browser.newContext()) {
            Page page = context.newPage();
            // the page jumps to the jbang:// URL right away, which no browser in a test can open,
            // so the load never finishes; the page itself is there and done by then
            page.navigate(launchPage + "?uri=" + URLEncoder.encode(jbangUri, StandardCharsets.UTF_8),
                    new Page.NavigateOptions().setWaitUntil(WaitUntilState.COMMIT));
            page.waitForFunction("document.getElementById('uri-display')?.textContent.startsWith('jbang:')");

            assertEquals(jbangUri, page.textContent("#uri-display"));
            assertEquals(command, page.textContent("#cli-command"));
        }
    }

    @Test
    void copyButtonCopiesTheCommandAndNothingBreaks() {
        List<String> scriptErrors = new ArrayList<>();
        try (BrowserContext context = browser.newContext(
                new Browser.NewContextOptions().setPermissions(List.of("clipboard-read", "clipboard-write")))) {
            Page page = context.newPage();
            page.onPageError(scriptErrors::add);
            page.navigate(launchPage + "?uri=" + URLEncoder.encode("jbang:///run/Hello%20World.java/arg", StandardCharsets.UTF_8),
                    new Page.NavigateOptions().setWaitUntil(WaitUntilState.COMMIT));
            page.waitForFunction("document.getElementById('uri-display')?.textContent.startsWith('jbang:')");

            assertEquals("CODE", page.evaluate("document.getElementById('cli-command').tagName"));
            page.click("#copy-btn");
            page.waitForFunction("document.getElementById('copy-btn').textContent.includes('Copied')");
            assertEquals("jbang run \"Hello World.java\" arg", page.evaluate("navigator.clipboard.readText()"));

            // the page used to fail in a timer three seconds after loading
            page.waitForTimeout(3500);
            assertEquals(List.of(), scriptErrors);
        }
    }

    @Test
    void commandSitsRightBelowTheLaunchButton() {
        try (BrowserContext context = browser.newContext()) {
            Page page = context.newPage();
            // without a jbang:// URL there is no command to show
            page.navigate(launchPage.toString());
            assertEquals(false, page.isVisible("#cli-command"));
            assertEquals(false, page.isVisible("#copy-btn"));

            page.navigate(launchPage + "?uri=" + URLEncoder.encode("jbang:///run/hello.java", StandardCharsets.UTF_8),
                    new Page.NavigateOptions().setWaitUntil(WaitUntilState.COMMIT));
            page.waitForFunction("document.getElementById('uri-display')?.textContent.startsWith('jbang:')");
            assertEquals(true, page.isVisible("#cli-command"));

            // in reading order: launch button, the command to run by hand, then what to install
            assertEquals(List.of("launch-btn", "cli-command", "copy-btn", "download-intro"), page.evaluate("""
                    [...document.querySelectorAll('#launch-btn, #cli-command, #copy-btn, #download-intro')].map((e) => e.id)
                    """));
            // nothing but the line introducing it sits between the button and the command
            assertEquals(true, page.evaluate("""
                    (() => {
                      const top = (id) => document.getElementById(id).getBoundingClientRect().top;
                      return top('cli-command') - top('launch-btn') < 200;
                    })()
                    """));
        }
    }
}
