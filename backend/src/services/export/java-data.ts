/** Geradores de dados de teste em Java (CPF, CNPJ, RG, CEP, nomes…): espelham os de Python/TypeScript. */
export function dataJava(pkg: string): string {
  return `package ${pkg};

import java.time.LocalDate;
import java.util.Locale;
import java.util.concurrent.ThreadLocalRandom;

/** Test data that changes on every run (avoids "already registered"). */
public final class Data {
    private static final String[][] REAL_ADDRESSES = {
        {"01310-100", "Avenida Paulista", "Bela Vista", "São Paulo", "SP"},
        {"01001-000", "Praça da Sé", "Sé", "São Paulo", "SP"},
    };
    private static final Object[][] UF_RANGES = {
        {"SP", "São Paulo", 1000, 19999}, {"RJ", "Rio de Janeiro", 20000, 28999}, {"ES", "Vitória", 29000, 29999},
        {"MG", "Belo Horizonte", 30000, 39999}, {"BA", "Salvador", 40000, 48999}, {"SE", "Aracaju", 49000, 49999},
        {"PE", "Recife", 50000, 56999}, {"AL", "Maceió", 57000, 57999}, {"PB", "João Pessoa", 58000, 58999},
        {"RN", "Natal", 59000, 59999}, {"CE", "Fortaleza", 60000, 63999}, {"PI", "Teresina", 64000, 64999},
        {"MA", "São Luís", 65000, 65999}, {"PA", "Belém", 66000, 68899}, {"AM", "Manaus", 69000, 69299},
        {"DF", "Brasília", 70000, 72799}, {"GO", "Goiânia", 72800, 76799}, {"MT", "Cuiabá", 78000, 78899},
        {"MS", "Campo Grande", 79000, 79999}, {"PR", "Curitiba", 80000, 87999}, {"SC", "Florianópolis", 88000, 89999},
        {"RS", "Porto Alegre", 90000, 99999},
    };
    private static final int[] AREA_CODES = {
        11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49,
        51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92,
        93, 94, 95, 96, 97, 98, 99,
    };
    private static final String[] FIRST_NAMES = {
        "Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Helena", "Isabela", "Juliana", "Larissa",
        "Mariana", "Natália", "Patrícia", "Rafaela", "Sofia", "Aline", "Bruno", "Carlos", "Daniel", "Eduardo", "Felipe",
        "Gustavo", "Henrique", "Igor", "João", "Lucas", "Marcos", "Pedro", "Rafael", "Thiago", "Vinícius",
    };
    private static final String[] LAST_NAMES = {
        "Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa",
        "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa", "Rocha", "Dias",
        "Nascimento", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas",
    };

    /** Address of the moment: CEP, street, district, city and state match within the same test. */
    private static final ThreadLocal<String[]> ADDRESS = new ThreadLocal<>();

    private Data() {}

    private static int rnd(int minInclusive, int maxInclusive) {
        return ThreadLocalRandom.current().nextInt(minInclusive, maxInclusive + 1);
    }

    private static int[] digits(int n) {
        int[] d = new int[n];
        for (int i = 0; i < n; i++) d[i] = rnd(0, 9);
        return d;
    }

    private static String join(int... d) {
        StringBuilder sb = new StringBuilder();
        for (int x : d) sb.append(x);
        return sb.toString();
    }

    private static int[] append(int[] a, int... extra) {
        int[] r = new int[a.length + extra.length];
        System.arraycopy(a, 0, r, 0, a.length);
        System.arraycopy(extra, 0, r, a.length, extra.length);
        return r;
    }

    private static int checkDigit(int[] nums, int[] weights) {
        int sum = 0;
        for (int i = 0; i < nums.length; i++) sum += nums[i] * weights[i];
        int rest = sum % 11;
        return rest < 2 ? 0 : 11 - rest;
    }

    private static String pick(String[] list) {
        return list[rnd(0, list.length - 1)];
    }

    private static String pad(int value, int width) {
        return String.format("%0" + width + "d", value);
    }

    public static String cpf() {
        int[] base = digits(9);
        int d1 = checkDigit(base, new int[] {10, 9, 8, 7, 6, 5, 4, 3, 2});
        int d2 = checkDigit(append(base, d1), new int[] {11, 10, 9, 8, 7, 6, 5, 4, 3, 2});
        String s = join(append(base, d1, d2));
        return s.substring(0, 3) + "." + s.substring(3, 6) + "." + s.substring(6, 9) + "-" + s.substring(9);
    }

    public static String cnpj() {
        int[] base = append(digits(8), 0, 0, 0, 1);
        int d1 = checkDigit(base, new int[] {5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2});
        int d2 = checkDigit(append(base, d1), new int[] {6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2});
        String s = join(append(base, d1, d2));
        return s.substring(0, 2) + "." + s.substring(2, 5) + "." + s.substring(5, 8) + "/" + s.substring(8, 12) + "-" + s.substring(12);
    }

    public static String rg() {
        int[] b = digits(8);
        int sum = 0;
        for (int i = 0; i < b.length; i++) sum += b[i] * (i + 2);
        int r = 11 - (sum % 11);
        String dv = r == 10 ? "X" : r == 11 ? "0" : String.valueOf(r);
        String s = join(b);
        return s.substring(0, 2) + "." + s.substring(2, 5) + "." + s.substring(5, 8) + "-" + dv;
    }

    public static String cnh() {
        int[] b = digits(9);
        int sum1 = 0;
        for (int i = 0; i < b.length; i++) sum1 += b[i] * (9 - i);
        int dv1 = sum1 % 11;
        int dsc = 0;
        if (dv1 >= 10) {
            dv1 = 0;
            dsc = 2;
        }
        int sum2 = 0;
        for (int i = 0; i < b.length; i++) sum2 += b[i] * (i + 1);
        int x = sum2 % 11;
        int dv2 = x - dsc < 0 ? x - dsc + 11 : x - dsc;
        if (dv2 >= 10) dv2 = 0;
        return join(b) + dv1 + dv2;
    }

    public static String titulo() {
        int[] seq = digits(8);
        int uf = rnd(3, 28);
        int sum = 0;
        for (int i = 0; i < seq.length; i++) sum += seq[i] * (i + 2);
        int dv1 = sum % 11;
        if (dv1 == 10) dv1 = 0;
        int dv2 = ((uf / 10) * 7 + (uf % 10) * 8 + dv1 * 9) % 11;
        if (dv2 == 10) dv2 = 0;
        return join(seq) + pad(uf, 2) + dv1 + dv2;
    }

    public static String pis() {
        int[] b = digits(10);
        int[] w = {3, 2, 9, 8, 7, 6, 5, 4, 3, 2};
        int sum = 0;
        for (int i = 0; i < b.length; i++) sum += b[i] * w[i];
        int dv = 11 - (sum % 11);
        if (dv >= 10) dv = 0;
        String s = join(b) + dv;
        return s.substring(0, 3) + "." + s.substring(3, 8) + "." + s.substring(8, 10) + "-" + s.charAt(10);
    }

    public static String cartao() {
        int[] b = append(new int[] {4}, digits(14));
        int total = 0;
        for (int i = 0; i < b.length; i++) {
            int v = b[i];
            if ((b.length - i + 1) % 2 == 0) {
                v *= 2;
                if (v > 9) v -= 9;
            }
            total += v;
        }
        return join(b) + ((10 - total % 10) % 10);
    }

    public static String placa() {
        String letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 3; i++) sb.append(letters.charAt(rnd(0, 25)));
        sb.append(rnd(0, 9)).append(letters.charAt(rnd(0, 25))).append(pad(rnd(0, 99), 2));
        return sb.toString();
    }

    public static String renavam() {
        int[] b = digits(10);
        int[] w = {3, 2, 9, 8, 7, 6, 5, 4, 3, 2};
        int sum = 0;
        for (int i = 0; i < b.length; i++) sum += b[i] * w[i];
        return join(b) + (((sum * 10) % 11) % 10);
    }

    private static String[] address() {
        if (ADDRESS.get() == null) cep();
        return ADDRESS.get();
    }

    public static String cep() {
        ADDRESS.set(REAL_ADDRESSES[rnd(0, REAL_ADDRESSES.length - 1)]);
        return ADDRESS.get()[0];
    }

    public static String cepAleatorio() {
        Object[] range = UF_RANGES[rnd(0, UF_RANGES.length - 1)];
        String n = pad(rnd((Integer) range[2], (Integer) range[3]), 5) + pad(rnd(0, 999), 3);
        String cep = n.substring(0, 5) + "-" + n.substring(5);
        ADDRESS.set(new String[] {cep, "Rua das Acácias", "Centro", (String) range[1], (String) range[0]});
        return cep;
    }

    public static String endereco() {
        return address()[1] + ", " + rnd(1, 999);
    }

    public static String bairro() {
        return address()[2];
    }

    public static String cidade() {
        return address()[3];
    }

    public static String uf() {
        return address()[4];
    }

    public static String celular() {
        return "(" + AREA_CODES[rnd(0, AREA_CODES.length - 1)] + ") 9" + rnd(6, 9) + pad(rnd(0, 999), 3) + "-" + pad(rnd(0, 9999), 4);
    }

    public static String telefone() {
        return "(" + AREA_CODES[rnd(0, AREA_CODES.length - 1)] + ") " + rnd(2, 5) + pad(rnd(0, 999), 3) + "-" + pad(rnd(0, 9999), 4);
    }

    public static String nome() {
        return pick(FIRST_NAMES);
    }

    public static String sobrenome() {
        return pick(LAST_NAMES);
    }

    public static String nomeCompleto() {
        return nome() + " " + sobrenome() + " " + sobrenome();
    }

    public static String nascimento() {
        int year = LocalDate.now().getYear() - rnd(18, 70);
        return pad(rnd(1, 28), 2) + "/" + pad(rnd(1, 12), 2) + "/" + year;
    }

    public static String senhaPadrao() {
        return "@Senha123";
    }

    public static String senhaForte() {
        String upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        String lower = "abcdefghijkmnopqrstuvwxyz";
        String digit = "23456789";
        String symbol = "@#$%&*!?";
        String all = upper + lower + digit + symbol;
        java.util.List<Character> chars = new java.util.ArrayList<>();
        chars.add(upper.charAt(rnd(0, upper.length() - 1)));
        chars.add(lower.charAt(rnd(0, lower.length() - 1)));
        chars.add(digit.charAt(rnd(0, digit.length() - 1)));
        chars.add(symbol.charAt(rnd(0, symbol.length() - 1)));
        for (int i = 0; i < 8; i++) chars.add(all.charAt(rnd(0, all.length() - 1)));
        java.util.Collections.shuffle(chars, ThreadLocalRandom.current());
        StringBuilder sb = new StringBuilder();
        for (char c : chars) sb.append(c);
        return sb.toString();
    }

    private static String randomId() {
        return Long.toString(Math.abs(ThreadLocalRandom.current().nextLong()), 36).toLowerCase(Locale.ROOT);
    }

    public static String uniqueEmail() {
        return "qa." + randomId().substring(0, 8) + "@example.com";
    }

    public static String uniqueUser() {
        return "qa_" + randomId().substring(0, 8);
    }

    public static String emailDescartavel() {
        return "qa" + Long.toHexString(System.currentTimeMillis()) + pad(rnd(0, 9999), 4) + "@yopmail.com";
    }

    public static String timestamp() {
        return String.valueOf(System.currentTimeMillis());
    }
}
`;
}
