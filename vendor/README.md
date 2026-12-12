# Dépendances intégrées au dépôt

## `xlsx-0.20.3.tgz` (SheetJS Community Edition)

SheetJS ne publie plus sur le registre npm (la dernière version npm, 0.18.5, a des
failles connues : prototype pollution, ReDoS). Le paquet officiel vient de
`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` ; il est gardé ici pour que
`npm ci` fonctionne sans accès à ce CDN (CI, réseaux filtrés, CDN indisponible).

- Licence : Apache-2.0
- Intégrité (identique au lockfile) :
  `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`

Mise à jour : télécharger la nouvelle archive depuis `cdn.sheetjs.com`, la placer ici,
changer `"xlsx": "file:vendor/xlsx-<version>.tgz"` dans `package.json`, puis `npm install`.
