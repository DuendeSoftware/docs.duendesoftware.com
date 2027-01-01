import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { products } from "virtual:dv-products";
import { productOf } from "../utils/versions";

const labelByKey = new Map(products.map((p) => [p.key, p.label]));

export const onRequest = defineRouteMiddleware((context) => {
  const { starlightRoute } = context.locals;
  const key = productOf(starlightRoute.entry.filePath ?? "");
  const topic = (key && labelByKey.get(key)) || "General";

  starlightRoute.head.push(
    {
      tag: "meta",
      attrs: { "data-pagefind-meta": `Topic: ${topic}` },
    },
    {
      tag: "meta",
      attrs: { "data-pagefind-filter": "product[content]", content: topic },
    },
  );
});
