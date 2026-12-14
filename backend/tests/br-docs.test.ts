jest.mock("../src/config/db", () => ({ prisma: {} }));
import { DOC_GENERATORS, generateRG, generateCNH, generateTituloEleitor, generatePIS, generateCartao, generatePlaca, generateRenavam, isValidRG, isValidCNH, isValidTitulo, isValidPIS, isValidLuhn, isValidRenavam, isValidPlaca } from "../src/services/br-docs";

describe("documentos brasileiros válidos (como o 4devs)", () => {
  it("validadores reconhecem números reais conhecidos", () => {
    expect(isValidLuhn("4111111111111111")).toBe(true); // cartão de teste público da Visa
    expect(isValidLuhn("4111111111111112")).toBe(false);
    expect(isValidCNH("02650306461")).toBe(true); // exemplo conhecido de CNH válida
    expect(isValidCNH("02650306462")).toBe(false);
    expect(isValidCNH("11111111111")).toBe(false);
    expect(isValidPlaca("ABC1D23")).toBe(true);
    expect(isValidPlaca("AB1D234")).toBe(false);
  });
  const cases: [string, () => string, (v: string) => boolean][] = [
    ["RG", generateRG, isValidRG],
    ["CNH", generateCNH, isValidCNH],
    ["título de eleitor", generateTituloEleitor, isValidTitulo],
    ["PIS", generatePIS, isValidPIS],
    ["cartão (Luhn)", generateCartao, isValidLuhn],
    ["placa Mercosul", generatePlaca, isValidPlaca],
    ["RENAVAM", generateRenavam, isValidRenavam],
  ];
  it.each(cases)("%s: 300 valores gerados, todos válidos e variados", (_n, gen, ok) => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const v = gen();
      expect(ok(v)).toBe(true);
      seen.add(v);
    }
    expect(seen.size).toBeGreaterThan(250);
  });
  it("formatos", () => {
    expect(generateRG()).toMatch(/^\d{2}\.\d{3}\.\d{3}-[\dX]$/);
    expect(generateCNH()).toMatch(/^\d{11}$/);
    expect(generateTituloEleitor()).toMatch(/^\d{12}$/);
    expect(generatePIS()).toMatch(/^\d{3}\.\d{5}\.\d{2}-\d$/);
    expect(generateCartao()).toMatch(/^4\d{15}$/);
    expect(generatePlaca()).toMatch(/^[A-Z]{3}\d[A-Z]\d{2}$/);
    expect(Object.keys(DOC_GENERATORS)).toHaveLength(7);
  });
});

import { inferFieldType, generateValid, generateInvalid, substituteVariables, valueForField, DYNAMIC_TOKENS } from "../src/services/test-data.service";
import { DOC_NAMES, DOC_TOKENS } from "../src/services/br-docs";

describe("integração com a Massa de dados", () => {
  it.each([
    ["RG", "rg"], ["Identidade", "rg"], ["CNH", "cnh"], ["Carteira de motorista", "cnh"], ["Título de eleitor", "titulo"], ["PIS/PASEP", "pis"],
    ["Número do cartão", "cartao"], ["Placa do veículo", "placa"], ["Renavam", "renavam"], ["CPF", "cpf"],
  ])("campo '%s' é reconhecido como %s", (hint, type) => expect(inferFieldType(hint)).toBe(type));

  it("CVV e validade do cartão não são tratados como número de cartão", () => {
    expect(inferFieldType("CVV do cartão")).not.toBe("cartao");
    expect(inferFieldType("Validade do cartão")).not.toBe("cartao");
    expect(inferFieldType("Nome no cartão")).not.toBe("cartao");
  });

  it("cada tipo tem variável dinâmica, valor válido gerado e valores inválidos para teste negativo", () => {
    for (const n of DOC_NAMES) {
      expect(DYNAMIC_TOKENS[n]).toBe(`{{${DOC_TOKENS[n]}}}`);
      expect(valueForField(new Map(), n, n)).toBe(`{{${DOC_TOKENS[n]}}}`);
      expect(generateValid(n)).toBeTruthy();
      expect(generateInvalid(n).length).toBeGreaterThan(0);
    }
  });

  it("as variáveis viram documentos válidos na hora de executar, diferentes a cada vez", () => {
    const out = substituteVariables(`"{{rg_valido}}" "{{cnh_valida}}" "{{titulo_valido}}" "{{pis_valido}}" "{{cartao_valido}}" "{{placa_valida}}" "{{renavam_valido}}"`, []);
    const [rg, cnh, tit, pis, car, placa, ren] = out.replace(/"/g, "").split(" ");
    expect(isValidRG(rg)).toBe(true);
    expect(isValidCNH(cnh)).toBe(true);
    expect(isValidTitulo(tit)).toBe(true);
    expect(isValidPIS(pis)).toBe(true);
    expect(isValidLuhn(car)).toBe(true);
    expect(isValidPlaca(placa)).toBe(true);
    expect(isValidRenavam(ren)).toBe(true);
    expect(substituteVariables('"{{cnh_valida}}"', [])).not.toBe(substituteVariables('"{{cnh_valida}}"', []));
  });

  it("valores inválidos de teste são mesmo inválidos", () => {
    expect(generateInvalid("cartao").some((v) => isValidLuhn(v))).toBe(false);
    expect(generateInvalid("cnh").some((v) => isValidCNH(v))).toBe(false);
    expect(generateInvalid("pis").some((v) => isValidPIS(v))).toBe(false);
    expect(generateInvalid("renavam").some((v) => isValidRenavam(v))).toBe(false);
    expect(generateInvalid("rg").some((v) => isValidRG(v))).toBe(false);
  });
});

import { generateCEP, generateCEPAleatorio, generateEndereco, generateBairro, generateCidade, generateUF, generateCelular, generateTelefoneFixo, generateNome, generateSobrenome, generateNomeCompleto, generateNascimento, generateSenhaForte, isValidCelular, isValidTelefoneFixo, isValidCEPFormat, isValidNascimento, isStrongPassword, resetPerson, UF_CAPITALS, ALL_GEN_NAMES, GEN_TOKENS, camelName } from "../src/services/br-docs";

describe("CEP, telefone, nome e outros (como o 4devs)", () => {
  it("CEP real (existe no ViaCEP) com rua, bairro, cidade e UF que combinam", () => {
    for (let i = 0; i < 40; i++) {
      resetPerson();
      const cep = generateCEP();
      const end = generateEndereco();
      if (cep === "01310-100") expect([end.startsWith("Avenida Paulista, "), generateBairro(), generateCidade(), generateUF()]).toEqual([true, "Bela Vista", "São Paulo", "SP"]);
      else expect([end.startsWith("Praça da Sé, "), generateBairro(), generateCidade(), generateUF()]).toEqual([true, "Sé", "São Paulo", "SP"]);
    }
  });
  it("CEP aleatório: formato válido dentro da faixa oficial da UF, cidade = capital da UF", () => {
    for (let i = 0; i < 300; i++) {
      resetPerson();
      const cep = generateCEPAleatorio();
      expect(isValidCEPFormat(cep)).toBe(true);
      expect(UF_CAPITALS[generateUF()]).toBe(generateCidade());
    }
  });
  it("celular e telefone fixo com DDD existente", () => {
    for (let i = 0; i < 300; i++) {
      expect(isValidCelular(generateCelular())).toBe(true);
      expect(isValidTelefoneFixo(generateTelefoneFixo())).toBe(true);
    }
  });
  it("nomes, nascimento de adulto e senha forte", () => {
    for (let i = 0; i < 300; i++) {
      expect(generateNome()).toMatch(/^\S+$/);
      expect(generateSobrenome()).toMatch(/^\S+$/);
      expect(generateNomeCompleto().split(" ")).toHaveLength(3);
      expect(isValidNascimento(generateNascimento())).toBe(true);
      expect(isStrongPassword(generateSenhaForte())).toBe(true);
    }
  });
  it("todo gerador tem token único e nome camelCase para o projeto exportado", () => {
    expect(new Set(ALL_GEN_NAMES.map((n) => GEN_TOKENS[n])).size).toBe(ALL_GEN_NAMES.length);
    expect(camelName("nome_completo")).toBe("nomeCompleto");
    expect(camelName("senha_forte")).toBe("senhaForte");
  });
  it("campos de endereço viram variáveis coerentes na mesma execução", () => {
    for (let i = 0; i < 30; i++) {
      const [cep, cidade, uf, bairro] = substituteVariables('"{{cep_valido}}|{{cidade}}|{{uf}}|{{bairro}}"', []).replace(/"/g, "").split("|");
      expect(cep).toMatch(/^\d{5}-\d{3}$/);
      expect([cidade, uf]).toEqual(["São Paulo", "SP"]);
      expect(bairro).toBe(cep === "01310-100" ? "Bela Vista" : "Sé");
    }
  });
});
