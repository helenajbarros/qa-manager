/** Projetos de teste "do cliente" em memória, para o detector. */
const pomSeleniumTestng = `<project>
  <properties><maven.compiler.source>11</maven.compiler.source><selenium.version>3.141.59</selenium.version></properties>
  <dependencies>
    <dependency><groupId>org.seleniumhq.selenium</groupId><artifactId>selenium-java</artifactId><version>\${selenium.version}</version></dependency>
    <dependency><groupId>org.testng</groupId><artifactId>testng</artifactId><version>7.8.0</version></dependency>
    <dependency><groupId>io.cucumber</groupId><artifactId>cucumber-java</artifactId><version>7.14.0</version></dependency>
    <dependency><groupId>io.cucumber</groupId><artifactId>cucumber-testng</artifactId><version>7.14.0</version></dependency>
    <dependency><groupId>io.github.cdimascio</groupId><artifactId>dotenv-java</artifactId><version>3.0.0</version></dependency>
  </dependencies>
</project>`;

export function clientSeleniumTestng(): Map<string, string> {
  return new Map<string, string>([
    ["acme-tests/pom.xml", pomSeleniumTestng],
    ["acme-tests/src/test/java/com/acme/qa/pages/LoginPage.java", "package com.acme.qa.pages;\npublic class LoginPage { }\n"],
    ["acme-tests/src/test/java/com/acme/qa/pages/CarrinhoPage.java", "package com.acme.qa.pages;\npublic class CarrinhoPage { }\n"],
    ["acme-tests/src/test/java/com/acme/qa/steps/LoginSteps.java", "package com.acme.qa.steps;\nimport io.cucumber.java.pt.Dado;\npublic class LoginSteps { }\n"],
    ["acme-tests/src/test/java/com/acme/qa/runner/RunTests.java", 'package com.acme.qa.runner;\n@CucumberOptions(features = "src/test/resources/features", glue = "com.acme.qa.steps")\npublic class RunTests extends AbstractTestNGCucumberTests {}\n'],
    ["acme-tests/src/test/java/com/acme/qa/tests/CheckoutTest.java", "package com.acme.qa.tests;\nimport org.testng.annotations.Test;\npublic class CheckoutTest { @Test public void ok() {} }\n"],
    ["acme-tests/src/test/resources/features/login.feature", "# language: pt\nFuncionalidade: Login\n  Cenário: entrar\n    Dado que acesso a home\n"],
    ["acme-tests/README.md", "# Acme tests"],
  ]);
}

export function clientPlaywrightJunit(): Map<string, string> {
  return new Map<string, string>([
    ["pom.xml", `<project><dependencies>
      <dependency><groupId>com.microsoft.playwright</groupId><artifactId>playwright</artifactId><version>1.48.0</version></dependency>
      <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.10.0</version></dependency>
    </dependencies></project>`],
    ["src/test/java/br/com/loja/tests/HomeIT.java", "package br.com.loja.tests;\nimport org.junit.jupiter.api.Test;\nclass HomeIT { @Test void abre() {} }\n"],
    ["src/test/java/br/com/loja/tests/BuscaIT.java", "package br.com.loja.tests;\nimport org.junit.jupiter.api.Test;\nclass BuscaIT { @Test void busca() {} }\n"],
    ["src/test/java/br/com/loja/po/HomePO.java", "package br.com.loja.po;\npublic class HomePO { }\n"],
  ]);
}

export function clientCypress(): Map<string, string> {
  return new Map<string, string>([
    ["package.json", '{"devDependencies":{"cypress":"^13.0.0","@badeball/cypress-cucumber-preprocessor":"^20.0.0"}}'],
    ["cypress.config.ts", "export default {}"],
    ["cypress/e2e/login.feature", "Feature: Login\n  Scenario: ok\n    Given I open the app\n"],
    ["cypress/support/step_definitions/login.ts", "// steps"],
  ]);
}

export function clientPytest(): Map<string, string> {
  return new Map<string, string>([
    ["requirements.txt", "pytest\nplaywright\npytest-playwright\n"],
    ["conftest.py", "import pytest"],
    ["tests/test_login.py", "def test_login(): pass"],
    ["tests/test_home.py", "def test_home(): pass"],
    ["pages/login_page.py", "class LoginPage: pass"],
  ]);
}

export function clientLegacy(): Map<string, string> {
  return new Map<string, string>([
    ["pom.xml", `<project><dependencies>
      <dependency><groupId>org.seleniumhq.selenium</groupId><artifactId>selenium-java</artifactId><version>3.141.59</version></dependency>
      <dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.13.2</version></dependency>
      <dependency><groupId>info.cukes</groupId><artifactId>cucumber-java</artifactId><version>1.2.5</version></dependency>
    </dependencies></project>`],
    ["src/test/java/com/velha/tests/LoginTest.java", "package com.velha.tests;\nimport org.junit.Test;\npublic class LoginTest { @Test public void ok() {} }\n"],
  ]);
}

export function clientNodeOld(): Map<string, string> {
  return new Map<string, string>([
    ["package.json", '{"devDependencies":{"cypress":"^9.7.0"}}'],
    ["cypress.json", "{}"],
    ["cypress/integration/a.spec.js", "// spec"],
  ]);
}
