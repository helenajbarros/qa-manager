import { orderForCrud } from "../src/services/crud-order";
test("dependentes antes dos pais", () => {
  expect(orderForCrud(["/usuarios", "/editais", "/inscricoes", "/outra"])).toEqual(["/inscricoes", "/editais", "/usuarios", "/outra"]);
});
