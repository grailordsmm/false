export const assetEntityTypes = {
  characters: { title: 'Characters', singular: 'character' },
  props: { title: 'Props', singular: 'prop' },
  environments: { title: 'Environments', singular: 'environment' },
  styles: { title: 'Styles', singular: 'style' },
  scenes: { title: 'Scenes', singular: 'scene' },
} as const

export type AssetEntityType = keyof typeof assetEntityTypes
export type AssetEntity = {
  id: string
  type: AssetEntityType
  name: string
  description: string
  referenceIds: string[]
}

export function isAssetEntityType(value?: string): value is AssetEntityType {
  return Boolean(value && Object.hasOwn(assetEntityTypes, value))
}
