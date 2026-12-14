/** Classes de apoio dos projetos Java exportados (config, navegador, evidências, helpers). */
import { Plan } from "./plan";
import { t } from "./i18n";
import { chosen, suiteVersion } from "./versions";

export type JavaFw = "playwright-java" | "selenium-java";
export type Runner = "junit5" | "testng";

/** Pacotes e pastas do projeto Java gerado (mudam quando o projeto do cliente é encaixado). */
export const cfg = {
  root: "qa",
  support: "qa.support",
  tests: "qa.tests",
  pages: "qa.pages",
  steps: "qa.steps",
  runner: "junit5" as Runner,
  featuresDir: "src/test/resources/features",
  /** pasta dos .feature no classpath (usada em @SelectClasspathResource / features=) */
  featuresClasspath: "features",
  testSuffix: "Test",
  pageSuffix: "Page",
};
/** Peças do ciclo de vida que mudam entre JUnit 5 e TestNG. */
export function lifecycle() {
  const ng = cfg.runner === "testng";
  return {
    ng,
    imports: ng
      ? "import java.lang.reflect.Method;\nimport org.testng.ITestResult;\nimport org.testng.annotations.AfterMethod;\nimport org.testng.annotations.BeforeMethod;"
      : "import org.junit.jupiter.api.AfterEach;\nimport org.junit.jupiter.api.BeforeEach;\nimport org.junit.jupiter.api.TestInfo;\nimport org.junit.jupiter.api.extension.RegisterExtension;",
    field: ng ? "" : "    @RegisterExtension\n    protected final Outcome outcome = new Outcome();\n\n",
    before: (name: string) => (ng ? `    @BeforeMethod(alwaysRun = true)\n    public void ${name}(Method method) {\n        testName = method.getName();` : `    @BeforeEach\n    void ${name}(TestInfo info) {\n        testName = info.getDisplayName();`),
    after: (name: string) => (ng ? `    @AfterMethod(alwaysRun = true)\n    public void ${name}(ITestResult result) {\n        boolean failed = !result.isSuccess();` : `    @AfterEach\n    void ${name}() {\n        boolean failed = outcome.failed;`),
  };
}

const DEFAULT_CFG = { ...cfg };
export function resetCfg(over: Partial<typeof cfg> = {}) {
  Object.assign(cfg, DEFAULT_CFG, over);
}

export const jp = (pkg: string) => `src/test/java/${pkg.replace(/\./g, "/")}`;

const q = (s: string) => JSON.stringify(s);

export function envJava(plan: Plan): string {
  const e = plan.env;
  return `package ${cfg.support};

import io.github.cdimascio.dotenv.Dotenv;

/** Settings: system property (-DNAME=…) > environment variable > .env file > default. */
public final class Env {
    private static final Dotenv DOTENV = Dotenv.configure().ignoreIfMissing().load();

    public static final String BASE_URL = get("BASE_URL", ${q(plan.baseUrl)}).replaceAll("/+$", "");
    public static final String LOGIN_URL = get("LOGIN_URL", ${q(plan.loginUrl)});
    public static final String DEFAULT_PROFILE = get(${q(e.defaultProfile)}, ${q(plan.mainProfile)});

    private static final String PREFIX = ${q(e.prefix)};
    private static final String USER_FIELD = ${q(e.userField)};
    private static final String PASS_FIELD = ${q(e.passField)};

    private Env() {}

    public static String get(String key, String fallback) {
        String value = System.getProperty(key);
        if (value == null || value.isEmpty()) value = System.getenv(key);
        if (value == null || value.isEmpty()) value = DOTENV.get(key);
        return value == null || value.isEmpty() ? fallback : value;
    }

    public static boolean flag(String key) {
        return "true".equalsIgnoreCase(get(key, "false"));
    }

    /** Reads a profile credential: cred("admin", "password"). */
    public static String cred(String profile, String field) {
        String name = profile.toUpperCase().replaceAll("[^A-Z0-9]", "_");
        String suffix = "username".equals(field) ? USER_FIELD : PASS_FIELD;
        String key = (PREFIX.isEmpty() ? "" : PREFIX + "_") + name + "_" + suffix;
        String value = get(key, "");
        if (value.isEmpty()) throw new IllegalStateException("Set " + key + " in the .env file");
        return value;
    }

    /** Absolute URLs pass through; paths are appended to BASE_URL. */
    public static String url(String target) {
        if (target.matches("^https?://.*")) return target;
        return BASE_URL + ("/".equals(target) ? "" : target);
    }
}
`;
}

export function outcomeJava(): string {
  return `package ${cfg.support};

import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.TestExecutionExceptionHandler;

/** Remembers whether the test failed, so evidence (trace/screenshot) is kept only when useful. */
public class Outcome implements TestExecutionExceptionHandler {
    public volatile boolean failed;

    @Override
    public void handleTestExecutionException(ExtensionContext context, Throwable throwable) throws Throwable {
        failed = true;
        throw throwable;
    }
}
`;
}

export function evidenceJava(): string {
  return `package ${cfg.support};

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.text.Normalizer;
import java.util.Locale;

/** Where screenshots, videos and traces go (folder reports/). */
public final class Evidence {
    private Evidence() {}

    public static String slug(String text) {
        String s = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
        if (s.length() > 60) s = s.substring(0, 60).replaceAll("-+$", "");
        return s.isEmpty() ? "step" : s;
    }

    public static Path file(String folder, String name) {
        try {
            Path dir = Paths.get("reports", folder);
            Files.createDirectories(dir);
            return dir.resolve(name);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public static Path screen(String test, int number, String label) {
        return file("screens/" + slug(test), String.format("%02d-%s.png", number, slug(label)));
    }
}
`;
}

// ---------------------------------------------------------------- Playwright

export function playwrightSupport(plan: Plan): Map<string, string> {
  const L = t(plan.opts.language);
  const ev = plan.opts.extras.evidence;
  const files = new Map<string, string>();

  files.set(
    `${jp(cfg.support)}/Browsers.java`,
    `package ${cfg.support};

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Playwright;

/** One Playwright + Chromium per run (Playwright downloads the browser on the first run). */
public final class Browsers {
    private static Playwright playwright;
    private static Browser browser;

    private Browsers() {}

    public static synchronized Browser get() {
        if (browser == null) {
            playwright = Playwright.create();
            browser = playwright.chromium().launch(new BrowserType.LaunchOptions().setHeadless(!Env.flag("HEADED")));
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                browser.close();
                playwright.close();
            }));
        }
        return browser;
    }
}
`
  );

  files.set(
    `${jp(cfg.support)}/Auth.java`,
    `package ${cfg.support};

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.LoadState;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

/** ${L.authDoc} */
final class Auth {
    private static final Path STATE = Paths.get(".auth", "user.json");
    private static boolean tried;
    private static boolean available;

    private Auth() {}

    /** Path of the saved session, or null when there are no credentials in .env. */
    static synchronized Path state(Browser browser) {
        if (tried) return available ? STATE : null;
        tried = true;
        String username;
        String password;
        try {
            username = Env.cred(Env.DEFAULT_PROFILE, "username");
            password = Env.cred(Env.DEFAULT_PROFILE, "password");
        } catch (IllegalStateException e) {
            return null; // ${L.authNoCreds}
        }
        try (BrowserContext context = browser.newContext()) {
            Page page = context.newPage();
            page.navigate(Env.LOGIN_URL);
            page.locator("input:not([type]), input[type=\\"text\\"], input[type=\\"email\\"], input[type=\\"tel\\"]").first().fill(username);
            Locator field = page.locator("input[type=\\"password\\"]").first();
            field.fill(password);
            field.press("Enter");
            try {
                page.waitForLoadState(LoadState.NETWORKIDLE);
            } catch (RuntimeException ignored) {
                // the page may keep polling: continue
            }
            Files.createDirectories(STATE.getParent());
            context.storageState(new BrowserContext.StorageStateOptions().setPath(STATE));
            available = true;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return available ? STATE : null;
    }
}
`
  );

  files.set(
    `${jp(cfg.support)}/Probe.java`,
    `package ${cfg.support};

import com.microsoft.playwright.Page;
${plan.uses.a11y ? "import com.deque.html.axecore.playwright.AxeBuilder;\nimport com.deque.html.axecore.results.Results;\nimport com.deque.html.axecore.results.Rule;\n" : ""}import com.microsoft.playwright.options.LoadState;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** Checks the tests share: page errors, network idle, load time${plan.uses.a11y ? ", accessibility" : ""}. */
public final class Probe {
    private Probe() {}

    /** ${L.errorsDoc} */
    public static List<String> watchErrors(Page page) {
        List<String> errors = new CopyOnWriteArrayList<>();
        page.onPageError(e -> errors.add("JS error: " + e));
        page.onResponse(r -> {
            int status = r.status();
            String type = r.request().resourceType();
            boolean api = "xhr".equals(type) || "fetch".equals(type);
            if (status >= 500 || (status >= 400 && status != 401 && status != 403 && api)) {
                errors.add("HTTP " + status + " at " + r.url());
            }
        });
        return errors;
    }

    public static void idle(Page page) {
        try {
            page.waitForLoadState(LoadState.NETWORKIDLE);
        } catch (RuntimeException ignored) {
            // the page may keep polling: continue
        }
    }

    /** Page load time in ms (Navigation Timing API). */
    public static long loadMs(Page page) {
        page.waitForLoadState(LoadState.LOAD);
        Object value = page.evaluate("() => { const n = performance.getEntriesByType('navigation')[0]; return n ? Math.round(n.loadEventEnd) : 0; }");
        return ((Number) value).longValue();
    }
${
  plan.uses.a11y
    ? `
    /** Serious and critical accessibility violations as "rule (impact)". */
    public static List<String> seriousA11y(Page page) {
        Results results = new AxeBuilder(page).analyze();
        List<String> serious = new ArrayList<>();
        for (Rule violation : results.getViolations()) {
            String impact = violation.getImpact();
            if ("serious".equals(impact) || "critical".equals(impact)) serious.add(violation.getId() + " (" + impact + ")");
        }
        return serious;
    }
`
    : ""
}}
`
  );

  const lc = lifecycle();
  files.set(
    `${jp(cfg.support)}/BaseTest.java`,
    `package ${cfg.support};

import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Tracing;
import java.nio.file.Path;
${ev ? "import java.nio.file.Paths;\n" : ""}${lc.imports}

/** Base of the tests: one isolated browser context per test, with the saved session when the test needs login. */
public abstract class BaseTest {
${lc.field}    protected BrowserContext context;
    protected Page page;
    private String testName;
    private int shots;

    /** Tests in "no session" groups return false (public pages, login screen). */
    protected boolean authenticated() {
        return true;
    }

${lc.before("openPage")}
        shots = 0;
        com.microsoft.playwright.Browser.NewContextOptions options = new com.microsoft.playwright.Browser.NewContextOptions().setViewportSize(1920, 1080);
        if (authenticated()) {
            Path state = Auth.state(Browsers.get());
            if (state != null) options.setStorageStatePath(state);
        }
${ev ? '        options.setRecordVideoDir(Paths.get("reports", "videos"));\n' : ""}        context = Browsers.get().newContext(options);
${ev ? "        context.tracing().start(new Tracing.StartOptions().setScreenshots(true).setSnapshots(true));\n" : ""}        page = context.newPage();
    }

${lc.after("closePage")}
${
  ev
    ? `        if (failed) {
            context.tracing().stop(new Tracing.StopOptions().setPath(Evidence.file("traces", Evidence.slug(testName) + ".zip")));
        } else {
            context.tracing().stop();
        }
`
    : "        if (failed) shot(\"failure\");\n"
}        context.close();
    }

    /** ${L.stepShotDoc} */
    protected void shot(String label) {
        try {
            page.screenshot(new Page.ScreenshotOptions().setPath(Evidence.screen(testName, ++shots, label)).setFullPage(true));
        } catch (RuntimeException ignored) {
            // ${L.stepShotSkip}
        }
    }
}
`
  );
  return files;
}

// ---------------------------------------------------------------- Selenium

export function seleniumSupport(plan: Plan): Map<string, string> {
  const L = t(plan.opts.language);
  const ev = plan.opts.extras.evidence;
  const files = new Map<string, string>();

  files.set(
    `${jp(cfg.support)}/Browser.java`,
    `package ${cfg.support};

import java.util.logging.Level;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.chrome.ChromeOptions;
import org.openqa.selenium.logging.LogType;
import org.openqa.selenium.logging.LoggingPreferences;

/** Starts Chrome (Selenium Manager downloads the matching driver automatically). */
public final class Browser {
    private Browser() {}

    public static WebDriver start() {
        ChromeOptions options = new ChromeOptions();
        if (!Env.flag("HEADED")) options.addArguments("--headless=new");
        options.addArguments("--window-size=1920,1080", "--disable-search-engine-choice-screen");
        LoggingPreferences logs = new LoggingPreferences();
        logs.enable(LogType.BROWSER, Level.SEVERE);
        options.setCapability("goog:loggingPrefs", logs);
        return new ChromeDriver(options);
    }
}
`
  );

  files.set(
    `${jp(cfg.support)}/Ui.java`,
    `package ${cfg.support};

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.openqa.selenium.By;
import org.openqa.selenium.ElementClickInterceptedException;
import org.openqa.selenium.JavascriptExecutor;
import org.openqa.selenium.Keys;
import org.openqa.selenium.NoSuchElementException;
import org.openqa.selenium.TimeoutException;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.logging.LogEntry;
import org.openqa.selenium.logging.LogType;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.Select;
import org.openqa.selenium.support.ui.WebDriverWait;
${plan.uses.a11y ? "import com.deque.html.axecore.results.Results;\nimport com.deque.html.axecore.results.Rule;\nimport com.deque.html.axecore.selenium.AxeBuilder;\n" : ""}
/** Actions with explicit waits: tests stay short and stable. */
public final class Ui {
    private Ui() {}

    private static WebDriverWait wait(WebDriver driver) {
        return new WebDriverWait(driver, Duration.ofSeconds(Integer.parseInt(Env.get("TIMEOUT_SECONDS", "10"))));
    }

    public static WebElement find(WebDriver driver, By by) {
        return wait(driver).until(ExpectedConditions.presenceOfElementLocated(by));
    }

    public static void click(WebDriver driver, By by) {
        WebElement element = wait(driver).until(ExpectedConditions.elementToBeClickable(by));
        try {
            element.click();
        } catch (ElementClickInterceptedException e) {
            ((JavascriptExecutor) driver).executeScript("arguments[0].click()", element);
        }
    }

    public static void fill(WebDriver driver, By by, String value) {
        WebElement element = wait(driver).until(ExpectedConditions.visibilityOfElementLocated(by));
        element.clear();
        element.sendKeys(value);
    }

    public static void select(WebDriver driver, By by, String value) {
        Select select = new Select(find(driver, by));
        try {
            select.selectByVisibleText(value);
        } catch (NoSuchElementException e) {
            select.selectByValue(value);
        }
    }

    public static void setChecked(WebDriver driver, By by, boolean checked) {
        WebElement element = find(driver, by);
        if (element.isSelected() != checked) element.click();
    }

    public static void press(WebDriver driver, By by, String key) {
        find(driver, by).sendKeys(key(key));
    }

    private static CharSequence key(String name) {
        switch (name) {
            case "Enter": return Keys.ENTER;
            case "Tab": return Keys.TAB;
            case "Escape": return Keys.ESCAPE;
            case "Backspace": return Keys.BACK_SPACE;
            case "Delete": return Keys.DELETE;
            case "ArrowDown": return Keys.ARROW_DOWN;
            case "ArrowUp": return Keys.ARROW_UP;
            case "ArrowLeft": return Keys.ARROW_LEFT;
            case "ArrowRight": return Keys.ARROW_RIGHT;
            case "Space": return " ";
            default: return name;
        }
    }

    /** True when the element exists and is displayed (does not wait). */
    public static boolean isVisible(WebDriver driver, By by) {
        List<WebElement> found = driver.findElements(by);
        return !found.isEmpty() && found.get(0).isDisplayed();
    }

    public static boolean isInvalid(WebDriver driver, By by) {
        Object valid = ((JavascriptExecutor) driver).executeScript("return arguments[0].checkValidity()", find(driver, by));
        return Boolean.FALSE.equals(valid);
    }

    public static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    public static void waitIdle(WebDriver driver) {
        try {
            wait(driver).until(d -> "complete".equals(((JavascriptExecutor) d).executeScript("return document.readyState")));
        } catch (TimeoutException ignored) {
            // the page may keep loading: continue
        }
    }

    /** Status of the last navigation (Navigation Timing). Unknown counts as OK. */
    public static boolean navigationOk(WebDriver driver) {
        Object status = ((JavascriptExecutor) driver).executeScript("const n = performance.getEntriesByType('navigation')[0]; return n && n.responseStatus ? n.responseStatus : 0;");
        long code = ((Number) status).longValue();
        return code == 0 || code < 400;
    }

    /** Page load time in ms (Navigation Timing API). */
    public static long loadMs(WebDriver driver) {
        waitIdle(driver);
        Object value = ((JavascriptExecutor) driver).executeScript("const n = performance.getEntriesByType('navigation')[0]; return n ? Math.round(n.loadEventEnd) : 0;");
        return ((Number) value).longValue();
    }

    /** Starts watching: discards what Chrome logged so far. */
    public static void clearLogs(WebDriver driver) {
        driver.manage().logs().get(LogType.BROWSER);
    }

    /** ${L.errorsDoc} (Chrome console: uncaught errors and 5xx responses.) */
    public static List<String> errors(WebDriver driver) {
        List<String> errors = new ArrayList<>();
        for (LogEntry entry : driver.manage().logs().get(LogType.BROWSER)) {
            String message = entry.getMessage();
            if (message.contains("Uncaught") || message.contains("status of 5") || message.matches("(?s).*(TypeError|ReferenceError|SyntaxError).*")) {
                errors.add("JS/HTTP: " + message.replaceAll("\\\\s+", " "));
            }
        }
        return errors;
    }

    /** Signs in with the default profile (skipped when there are no credentials in .env). */
    public static void login(WebDriver driver) {
        String username;
        String password;
        try {
            username = Env.cred(Env.DEFAULT_PROFILE, "username");
            password = Env.cred(Env.DEFAULT_PROFILE, "password");
        } catch (IllegalStateException e) {
            return; // ${L.authNoCreds}
        }
        driver.get(Env.LOGIN_URL);
        String before = driver.getCurrentUrl();
        find(driver, By.cssSelector("input:not([type]), input[type='text'], input[type='email'], input[type='tel']")).sendKeys(username);
        WebElement field = find(driver, By.cssSelector("input[type='password']"));
        field.sendKeys(password);
        field.sendKeys(Keys.ENTER);
        try {
            wait(driver).until(d -> !d.getCurrentUrl().equals(before) || d.findElements(By.cssSelector("input[type='password']")).isEmpty());
        } catch (TimeoutException ignored) {
            // login may be a single-page flow: continue
        }
        waitIdle(driver);
    }
${
  plan.uses.a11y
    ? `
    /** Serious and critical accessibility violations as "rule (impact)". */
    public static List<String> seriousA11y(WebDriver driver) {
        Results results = new AxeBuilder().analyze(driver);
        List<String> serious = new ArrayList<>();
        for (Rule violation : results.getViolations()) {
            String impact = violation.getImpact();
            if ("serious".equals(impact) || "critical".equals(impact)) serious.add(violation.getId() + " (" + impact + ")");
        }
        return serious;
    }
`
    : ""
}}
`
  );

  const lc = lifecycle();
  files.set(
    `${jp(cfg.support)}/BaseTest.java`,
    `package ${cfg.support};

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
${lc.imports}
import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import org.openqa.selenium.WebDriver;

/** Base of the tests: a fresh Chrome per test, signed in when the test needs login. */
public abstract class BaseTest {
${lc.field}    protected WebDriver driver;
    private String testName;
    private int shots;

    /** Tests in "no session" groups return false (public pages, login screen). */
    protected boolean authenticated() {
        return true;
    }

${lc.before("openBrowser")}
        shots = 0;
        driver = Browser.start();
        if (authenticated()) Ui.login(driver);
    }

${lc.after("closeBrowser")}
${
  ev
    ? `        try {
            if (failed) save(Evidence.file("failures", Evidence.slug(testName) + ".png"));
        } finally {
            driver.quit();
        }
    }`
    : `        driver.quit();
    }`
}

    /** ${L.stepShotDoc} */
    protected void shot(String label) {
        save(Evidence.screen(testName, ++shots, label));
    }

    private void save(java.nio.file.Path path) {
        try {
            Files.write(path, ((TakesScreenshot) driver).getScreenshotAs(OutputType.BYTES));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (RuntimeException ignored) {
            // ${L.stepShotSkip}
        }
    }
}
`
  );
  return files;
}

// ---------------------------------------------------------------- Maven

export interface JavaDep { g: string; a: string; v: string }

/** Dependências de teste que o projeto gerado precisa. */
export function javaDeps(plan: Plan, fw: JavaFw, bdd: boolean): JavaDep[] {
  const d = (g: string, a: string, v: string): JavaDep => ({ g, a, v });
  const cuc = chosen("cucumber-jvm");
  return [
    ...(cfg.runner === "testng" ? [d("org.testng", "testng", chosen("testng"))] : [d("org.junit.jupiter", "junit-jupiter", chosen("junit5"))]),
    d("io.github.cdimascio", "dotenv-java", chosen("dotenv-java")),
    ...(fw === "playwright-java"
      ? [d("com.microsoft.playwright", "playwright", chosen("playwright-java")), ...(plan.uses.a11y ? [d("com.deque.html.axe-core", "playwright", "4.9.1")] : [])]
      : [d("org.seleniumhq.selenium", "selenium-java", chosen("selenium-java")), ...(plan.uses.a11y ? [d("com.deque.html.axe-core", "selenium", "4.9.1")] : [])]),
    ...(bdd
      ? [
          d("io.cucumber", "cucumber-java", cuc),
          ...(cfg.runner === "testng" ? [d("io.cucumber", "cucumber-testng", cuc)] : [d("io.cucumber", "cucumber-junit-platform-engine", cuc), d("org.junit.platform", "junit-platform-suite", suiteVersion())]),
          d("io.cucumber", "cucumber-picocontainer", cuc),
        ]
      : []),
  ];
}

export function pomXml(plan: Plan, fw: JavaFw, bdd: boolean): string {
  const deps = javaDeps(plan, fw, bdd)
    .map((x) => `        <dependency>\n            <groupId>${x.g}</groupId>\n            <artifactId>${x.a}</artifactId>\n            <version>${x.v}</version>\n            <scope>test</scope>\n        </dependency>`)
    .join("\n");
  const L = t(plan.opts.language);
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <groupId>${cfg.root}.autopilot</groupId>
    <artifactId>${plan.name}-${fw === "playwright-java" ? "playwright" : "selenium"}</artifactId>
    <version>1.0.0</version>
    <name>${plan.input.projectName.replace(/[<>&]/g, "")}</name>
    <description>${L.pkgDescription(plan.input.projectName).replace(/[<>&]/g, "")}</description>

    <properties>
        <maven.compiler.release>17</maven.compiler.release>
        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    </properties>

    <dependencies>
${deps}
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-compiler-plugin</artifactId>
                <version>3.13.0</version>
            </plugin>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-surefire-plugin</artifactId>
                <version>3.5.1</version>
                <configuration>
                    <reportsDirectory>reports/surefire</reportsDirectory>
                </configuration>
            </plugin>
        </plugins>
    </build>
</project>
`;
}
