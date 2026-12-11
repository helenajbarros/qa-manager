import { ALL_GEN_NAMES, camelName } from "../br-docs";

/** Geradores de documentos (RG, CNH, título, PIS, cartão, placa, RENAVAM) nos projetos exportados. */


/** Tabelas usadas pelos geradores de pessoa/endereço (TypeScript). Vai antes de `export const data`. */
export function docsTsPre(): string {
  return `interface Addr {
  cep: string;
  street: string;
  district: string;
  city: string;
  uf: string;
}

/** Real addresses (they exist in ViaCEP), so address lookup by CEP works. */
const REAL_ADDRESSES: Addr[] = [
  { cep: '01310-100', street: 'Avenida Paulista', district: 'Bela Vista', city: 'São Paulo', uf: 'SP' },
  { cep: '01001-000', street: 'Praça da Sé', district: 'Sé', city: 'São Paulo', uf: 'SP' },
];

/** Official CEP ranges per state: [uf, capital, first, last]. */
const UF_RANGES: [string, string, number, number][] = [
  ['SP', 'São Paulo', 1000, 19999],
  ['RJ', 'Rio de Janeiro', 20000, 28999],
  ['ES', 'Vitória', 29000, 29999],
  ['MG', 'Belo Horizonte', 30000, 39999],
  ['BA', 'Salvador', 40000, 48999],
  ['SE', 'Aracaju', 49000, 49999],
  ['PE', 'Recife', 50000, 56999],
  ['AL', 'Maceió', 57000, 57999],
  ['PB', 'João Pessoa', 58000, 58999],
  ['RN', 'Natal', 59000, 59999],
  ['CE', 'Fortaleza', 60000, 63999],
  ['PI', 'Teresina', 64000, 64999],
  ['MA', 'São Luís', 65000, 65999],
  ['PA', 'Belém', 66000, 68899],
  ['AM', 'Manaus', 69000, 69299],
  ['DF', 'Brasília', 70000, 72799],
  ['GO', 'Goiânia', 72800, 76799],
  ['MT', 'Cuiabá', 78000, 78899],
  ['MS', 'Campo Grande', 79000, 79999],
  ['PR', 'Curitiba', 80000, 87999],
  ['SC', 'Florianópolis', 88000, 89999],
  ['RS', 'Porto Alegre', 90000, 99999],
];

const AREA_CODES = [
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53,
  54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96,
  97, 98, 99,
];
const FIRST_NAMES = [
  'Ana', 'Beatriz', 'Camila', 'Daniela', 'Eduarda', 'Fernanda', 'Gabriela', 'Helena', 'Isabela', 'Juliana', 'Larissa', 'Mariana',
  'Natália', 'Patrícia', 'Rafaela', 'Sofia', 'Aline', 'Bruno', 'Carlos', 'Daniel', 'Eduardo', 'Felipe', 'Gustavo', 'Henrique',
  'Igor', 'João', 'Lucas', 'Marcos', 'Pedro', 'Rafael', 'Thiago', 'Vinícius',
];
const LAST_NAMES = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Rodrigues', 'Ferreira', 'Alves', 'Pereira', 'Lima', 'Gomes', 'Costa', 'Ribeiro',
  'Martins', 'Carvalho', 'Almeida', 'Lopes', 'Soares', 'Fernandes', 'Vieira', 'Barbosa', 'Rocha', 'Dias', 'Nascimento', 'Andrade',
  'Moreira', 'Nunes', 'Marques', 'Machado', 'Mendes', 'Freitas',
];

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}
const between = (min: number, max: number): number => min + Math.floor(Math.random() * (max - min + 1));
const pad = (n: number, size = 2): string => String(n).padStart(size, '0');

/** Address of the moment: CEP, street, district, city and state match within the same test. */
let currentAddress: Addr | null = null;
const address = (): Addr => (currentAddress ??= pick(REAL_ADDRESSES));

`;
}

/** Membros extras do objeto `data` (TypeScript). Depende de `digits(n)` do gerador base. */
export function docsTs(): string {
  return `  rg(): string {
    const b = digits(8);
    const r = 11 - (b.reduce((a, x, i) => a + x * (i + 2), 0) % 11);
    const dv = r === 10 ? 'X' : r === 11 ? '0' : String(r);
    const s = b.join('');
    return \`\${s.slice(0, 2)}.\${s.slice(2, 5)}.\${s.slice(5, 8)}-\${dv}\`;
  },
  cnh(): string {
    const b = digits(9);
    let dv1 = b.reduce((a, x, i) => a + x * (9 - i), 0) % 11;
    let dsc = 0;
    if (dv1 >= 10) {
      dv1 = 0;
      dsc = 2;
    }
    const x = b.reduce((a, n, i) => a + n * (i + 1), 0) % 11;
    let dv2 = x - dsc < 0 ? x - dsc + 11 : x - dsc;
    if (dv2 >= 10) dv2 = 0;
    return \`\${b.join('')}\${dv1}\${dv2}\`;
  },
  titulo(): string {
    const seq = digits(8);
    const uf = 3 + Math.floor(Math.random() * 26);
    let dv1 = seq.reduce((a, x, i) => a + x * (i + 2), 0) % 11;
    if (dv1 === 10) dv1 = 0;
    let dv2 = (Math.floor(uf / 10) * 7 + (uf % 10) * 8 + dv1 * 9) % 11;
    if (dv2 === 10) dv2 = 0;
    return \`\${seq.join('')}\${String(uf).padStart(2, '0')}\${dv1}\${dv2}\`;
  },
  pis(): string {
    const b = digits(10);
    const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let dv = 11 - (b.reduce((a, x, i) => a + x * w[i], 0) % 11);
    if (dv >= 10) dv = 0;
    const s = \`\${b.join('')}\${dv}\`;
    return \`\${s.slice(0, 3)}.\${s.slice(3, 8)}.\${s.slice(8, 10)}-\${s.slice(10)}\`;
  },
  cartao(): string {
    const b = [4, ...digits(14)];
    let sum = 0;
    b.forEach((x, i) => {
      let v = x;
      if ((b.length - i + 1) % 2 === 0) {
        v *= 2;
        if (v > 9) v -= 9;
      }
      sum += v;
    });
    return \`\${b.join('')}\${(10 - (sum % 10)) % 10}\`;
  },
  placa(): string {
    const letter = (): string => String.fromCharCode(65 + Math.floor(Math.random() * 26));
    const digit = (): number => Math.floor(Math.random() * 10);
    return \`\${letter()}\${letter()}\${letter()}\${digit()}\${letter()}\${digit()}\${digit()}\`;
  },
  renavam(): string {
    const b = digits(10);
    const w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const dv = ((b.reduce((a, x, i) => a + x * w[i], 0) * 10) % 11) % 10;
    return \`\${b.join('')}\${dv}\`;
  },
  cep(): string {
    currentAddress = pick(REAL_ADDRESSES);
    return currentAddress.cep;
  },
  cepAleatorio(): string {
    const [uf, city, first, last] = pick(UF_RANGES);
    const n = pad(between(first, last), 5) + pad(between(0, 999), 3);
    currentAddress = { cep: \`\${n.slice(0, 5)}-\${n.slice(5)}\`, street: 'Rua das Acácias', district: 'Centro', city, uf };
    return currentAddress.cep;
  },
  endereco: (): string => \`\${address().street}, \${between(1, 999)}\`,
  bairro: (): string => address().district,
  cidade: (): string => address().city,
  uf: (): string => address().uf,
  celular: (): string => \`(\${pick(AREA_CODES)}) 9\${between(6, 9)}\${pad(between(0, 999), 3)}-\${pad(between(0, 9999), 4)}\`,
  telefone: (): string => \`(\${pick(AREA_CODES)}) \${between(2, 5)}\${pad(between(0, 999), 3)}-\${pad(between(0, 9999), 4)}\`,
  nome: (): string => pick(FIRST_NAMES),
  sobrenome: (): string => pick(LAST_NAMES),
  nomeCompleto: (): string => \`\${pick(FIRST_NAMES)} \${pick(LAST_NAMES)} \${pick(LAST_NAMES)}\`,
  nascimento(): string {
    const year = new Date().getFullYear() - between(18, 70);
    return \`\${pad(between(1, 28))}/\${pad(between(1, 12))}/\${year}\`;
  },
  emailDescartavel: (): string => \`qa\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 6)}@yopmail.com\`,
  senhaPadrao: (): string => '@Senha123',
  senhaForte(): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digit = '23456789';
    const symbol = '@#$%&*!?';
    const all = upper + lower + digit + symbol;
    const chars = [pick([...upper]), pick([...lower]), pick([...digit]), pick([...symbol]), ...Array.from({ length: 8 }, () => pick([...all]))];
    for (let i = chars.length - 1; i > 0; i--) {
      const j = between(0, i);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  },
`;
}

/** Funções extras de support/data.py (Python). Usa random e string do módulo base. */
export function docsPy(): string {
  return `


def _digits(n: int) -> list[int]:
    return [random.randint(0, 9) for _ in range(n)]


def rg() -> str:
    b = _digits(8)
    r = 11 - (sum(x * (i + 2) for i, x in enumerate(b)) % 11)
    dv = "X" if r == 10 else "0" if r == 11 else str(r)
    s = "".join(map(str, b))
    return f"{s[:2]}.{s[2:5]}.{s[5:8]}-{dv}"


def cnh() -> str:
    b = _digits(9)
    dv1 = sum(x * (9 - i) for i, x in enumerate(b)) % 11
    dsc = 0
    if dv1 >= 10:
        dv1, dsc = 0, 2
    x = sum(n * (i + 1) for i, n in enumerate(b)) % 11
    dv2 = x - dsc + 11 if x - dsc < 0 else x - dsc
    if dv2 >= 10:
        dv2 = 0
    return "".join(map(str, b)) + f"{dv1}{dv2}"


def titulo() -> str:
    seq = _digits(8)
    uf = random.randint(3, 28)
    dv1 = sum(x * (i + 2) for i, x in enumerate(seq)) % 11
    if dv1 == 10:
        dv1 = 0
    dv2 = ((uf // 10) * 7 + (uf % 10) * 8 + dv1 * 9) % 11
    if dv2 == 10:
        dv2 = 0
    return "".join(map(str, seq)) + f"{uf:02d}{dv1}{dv2}"


def pis() -> str:
    b = _digits(10)
    w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    dv = 11 - (sum(x * w[i] for i, x in enumerate(b)) % 11)
    if dv >= 10:
        dv = 0
    s = "".join(map(str, b)) + str(dv)
    return f"{s[:3]}.{s[3:8]}.{s[8:10]}-{s[10]}"


def cartao() -> str:
    b = [4, *_digits(14)]
    total = 0
    for i, x in enumerate(b):
        v = x
        if (len(b) - i + 1) % 2 == 0:
            v *= 2
            if v > 9:
                v -= 9
        total += v
    return "".join(map(str, b)) + str((10 - total % 10) % 10)


def placa() -> str:
    letter = string.ascii_uppercase
    return (
        "".join(random.choices(letter, k=3))
        + str(random.randint(0, 9))
        + random.choice(letter)
        + f"{random.randint(0, 99):02d}"
    )


def renavam() -> str:
    b = _digits(10)
    w = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    dv = ((sum(x * w[i] for i, x in enumerate(b)) * 10) % 11) % 10
    return "".join(map(str, b)) + str(dv)


class _Addr:
    cep = ""
    street = ""
    district = ""
    city = ""
    uf = ""


_REAL_ADDRESSES = [
    ("01310-100", "Avenida Paulista", "Bela Vista", "São Paulo", "SP"),
    ("01001-000", "Praça da Sé", "Sé", "São Paulo", "SP"),
]
_UF_RANGES = [
    ("SP", "São Paulo", 1000, 19999), ("RJ", "Rio de Janeiro", 20000, 28999), ("ES", "Vitória", 29000, 29999),
    ("MG", "Belo Horizonte", 30000, 39999), ("BA", "Salvador", 40000, 48999), ("SE", "Aracaju", 49000, 49999),
    ("PE", "Recife", 50000, 56999), ("AL", "Maceió", 57000, 57999), ("PB", "João Pessoa", 58000, 58999),
    ("RN", "Natal", 59000, 59999), ("CE", "Fortaleza", 60000, 63999), ("PI", "Teresina", 64000, 64999),
    ("MA", "São Luís", 65000, 65999), ("PA", "Belém", 66000, 68899), ("AM", "Manaus", 69000, 69299),
    ("DF", "Brasília", 70000, 72799), ("GO", "Goiânia", 72800, 76799), ("MT", "Cuiabá", 78000, 78899),
    ("MS", "Campo Grande", 79000, 79999), ("PR", "Curitiba", 80000, 87999), ("SC", "Florianópolis", 88000, 89999),
    ("RS", "Porto Alegre", 90000, 99999),
]  # fmt: skip
_AREA_CODES = [
    11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49,
    51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92,
    93, 94, 95, 96, 97, 98, 99,
]  # fmt: skip
_FIRST_NAMES = [
    "Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Helena", "Isabela", "Juliana", "Larissa",
    "Mariana", "Natália", "Patrícia", "Rafaela", "Sofia", "Aline", "Bruno", "Carlos", "Daniel", "Eduardo", "Felipe",
    "Gustavo", "Henrique", "Igor", "João", "Lucas", "Marcos", "Pedro", "Rafael", "Thiago", "Vinícius",
]  # fmt: skip
_LAST_NAMES = [
    "Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa",
    "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa", "Rocha", "Dias",
    "Nascimento", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas",
]  # fmt: skip


def _address() -> type[_Addr]:
    """Address of the moment: CEP, street, district, city and state match within the same test."""
    if not _Addr.cep:
        cep()
    return _Addr


def cep() -> str:
    _Addr.cep, _Addr.street, _Addr.district, _Addr.city, _Addr.uf = random.choice(_REAL_ADDRESSES)
    return _Addr.cep


def cep_aleatorio() -> str:
    uf_, city_, first, last = random.choice(_UF_RANGES)
    n = f"{random.randint(first, last):05d}{random.randint(0, 999):03d}"
    _Addr.cep, _Addr.street, _Addr.district, _Addr.city, _Addr.uf = (
        f"{n[:5]}-{n[5:]}",
        "Rua das Acácias",
        "Centro",
        city_,
        uf_,
    )
    return _Addr.cep


def endereco() -> str:
    return f"{_address().street}, {random.randint(1, 999)}"


def bairro() -> str:
    return _address().district


def cidade() -> str:
    return _address().city


def uf() -> str:
    return _address().uf


def celular() -> str:
    return f"({random.choice(_AREA_CODES)}) 9{random.randint(6, 9)}{random.randint(0, 999):03d}-{random.randint(0, 9999):04d}"


def telefone() -> str:
    return f"({random.choice(_AREA_CODES)}) {random.randint(2, 5)}{random.randint(0, 999):03d}-{random.randint(0, 9999):04d}"


def nome() -> str:
    return random.choice(_FIRST_NAMES)


def sobrenome() -> str:
    return random.choice(_LAST_NAMES)


def nome_completo() -> str:
    return f"{nome()} {sobrenome()} {sobrenome()}"


def nascimento() -> str:
    import datetime

    year = datetime.date.today().year - random.randint(18, 70)
    return f"{random.randint(1, 28):02d}/{random.randint(1, 12):02d}/{year}"


def email_descartavel() -> str:
    import time

    return f"qa{int(time.time() * 1000):x}{random.randint(0, 9999):04d}@yopmail.com"


def senha_padrao() -> str:
    return "@Senha123"


def senha_forte() -> str:
    upper, lower, digit, symbol = (
        "ABCDEFGHJKLMNPQRSTUVWXYZ",
        "abcdefghijkmnopqrstuvwxyz",
        "23456789",
        "@#$%&*!?",
    )
    chars = [
        random.choice(upper),
        random.choice(lower),
        random.choice(digit),
        random.choice(symbol),
    ]
    chars += random.choices(upper + lower + digit + symbol, k=8)
    random.shuffle(chars)
    return "".join(chars)
`;
}

/** Entradas \`nome: data.nome,\` para os mapas de geradores dos passos BDD. */
export const docMapEntries = (indent: string): string => ALL_GEN_NAMES.map((n) => `${indent}${n}: data.${camelName(n)},`).join("\n");
