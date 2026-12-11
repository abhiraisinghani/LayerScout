---
name: Add a basemap
about: Suggest an openly available XYZ tile layer for the default list
title: 'Add basemap: '
labels: basemap
---

Fill in the layer below. Keep the double quotes around text values. A check runs automatically and replies here; if the layer passes, a pull request is opened for a maintainer to merge.

Tip: in the app, add the layer under **Add an XYZ layer** and click **Suggest**, which fills this in for you.

```ts
  {
    id: "my-layer",
    name: "My layer",
    url: "https://tiles.example.com/{z}/{x}/{y}.png",
    minZoom: 0,
    maxZoom: 19,
    attribution: "&copy; Example contributors",
  },
```

- Provider terms / licence: (link)
