jest.mock("../../src/repositories/items", () => ({ findOne: jest.fn(), create: jest.fn() }));
jest.mock("../../src/repositories/rateCard", () => ({ findOne: jest.fn() }));
const Items = require("../../src/repositories/items");
const { ensureWeddingCardParent } = require("../../src/services/weddingCardParent");

test("the Wedding Card item starts without cards and keeps later subcategory changes", async () => {
  const document = { Item_name: "Wedding Card", weddingCardVariants: [], save: jest.fn() };
  Items.findOne.mockResolvedValue(null);
  Items.create.mockResolvedValue(document);
  await ensureWeddingCardParent();
  expect(document.weddingCardVariants).toEqual([]);
  expect(document.weddingCardSubcategories.map((row) => row.code)).toEqual(["M", "K"]);

  document.weddingCardSubcategories = [{ code: "PREM", label: "Premium Cards" }];
  Items.findOne.mockResolvedValue(document);
  await ensureWeddingCardParent();
  expect(document.weddingCardSubcategories).toEqual([{ code: "PREM", label: "Premium Cards" }]);
  expect(document.save).toHaveBeenCalledTimes(1);
});
