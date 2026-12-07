import { describe, expect, test } from "bun:test";
import { alternarNota, tieneNota, trocearNotas } from "./notas-rapidas";

/**
 * Los atajos de nota escriben en el mismo campo que el cajero.
 *
 * Si esto se equivoca, o la cocina recibe "sin sal · Sin sal", o un toque en un
 * atajo borra la frase que el cajero acababa de teclear a mano.
 */

describe("trocear", () => {
  test("separa por el punto medio y limpia los espacios", () => {
    expect(trocearNotas("No salt ·  On the side ")).toEqual(["No salt", "On the side"]);
  });

  test("un campo vacío no son notas", () => {
    expect(trocearNotas("")).toEqual([]);
    expect(trocearNotas("  ·  ")).toEqual([]);
  });
});

describe("saber si ya está", () => {
  test("no distingue mayúsculas: la tecleada a mano es la misma nota", () => {
    expect(tieneNota("no salt", "No salt")).toBe(true);
    expect(tieneNota("NO SALT · on the side", "On the side")).toBe(true);
  });

  test("no confunde una nota con otra que la contiene", () => {
    expect(tieneNota("No salt and no chili", "No salt")).toBe(false);
  });
});

describe("alternar", () => {
  test("añade al final, detrás de lo ya escrito", () => {
    expect(alternarNota("Medium rare", "On the side")).toBe("Medium rare · On the side");
  });

  test("desde vacío no deja separadores sueltos", () => {
    expect(alternarNota("", "No salt")).toBe("No salt");
  });

  test("quita la nota sin tocar el resto", () => {
    expect(alternarNota("No salt · On the side · Well done", "On the side")).toBe(
      "No salt · Well done",
    );
  });

  test("quitar la única nota deja el campo vacío, no un separador", () => {
    expect(alternarNota("No salt", "No salt")).toBe("");
  });

  test("quita también la que se tecleó a mano en minúsculas", () => {
    expect(alternarNota("mild spice · on the side", "Mild spice")).toBe("on the side");
  });

  test("añadir dos veces no duplica: la segunda la quita", () => {
    const una = alternarNota("", "No salt");
    expect(alternarNota(una, "No salt")).toBe("");
  });
});
