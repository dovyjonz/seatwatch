import {useMemo} from 'react'
import type {Entity} from '@githubnext/projections-sdk/kit'
import {tableSortControls} from '@githubnext/projections-sdk/kit'
import {ContentView, DataTable, EmptyDomain, Stack, useTableProps} from '@githubnext/projections-sdk/kit/react'
import type {DataTableColumn, RendererProps, ViewOptions} from '@githubnext/projections-sdk/kit/react'

/** What starts the work, in the order the table lists it. */
const kinds: Record<string, string> = {
  command: 'Chat command',
  message: 'Chat event',
  button: 'Chat button',
  route: 'Mini App route',
  background: 'Background work',
}

const through = (entity: Entity) => (entity.data?.through as string[] | undefined) ?? []
const access = (entity: Entity) => (entity.data?.access as Record<string, string> | undefined) ?? {}

const nouns = Object.fromEntries(
  Object.entries(kinds).map(([kind, word]) => [
    kind,
    {singular: word.toLowerCase(), plural: kind === 'background' ? 'background jobs' : `${word.toLowerCase()}s`},
  ]),
)

const surface: DataTableColumn<Entity> = {
  id: 'surface',
  label: 'Surface',
  value: entity => entity.label,
  font: entity => (entity.kind === 'message' || entity.kind === 'background' ? 'text' : 'code'),
}
const operations: DataTableColumn<Entity> = {
  id: 'through',
  label: 'Through',
  value: entity => through(entity).join(', '),
  render: entity => (
    <Stack gap={1}>
      {through(entity).map((name, index, names) => (
        <span key={name}>{index < names.length - 1 ? `${name}, ` : name}</span>
      ))}
    </Stack>
  ),
  font: 'code',
}

export const options: ViewOptions = {
  nouns,
  subjectNoun: 'bot store',
  controls: tableSortControls({columns: [surface, operations]}),
}

/** One row per bot surface: the store operations it goes through, and what that does to each table. */
export function View(props: RendererProps) {
  const {model} = props
  const table = useTableProps(props)
  const rows = useMemo(() => {
    const order = Object.keys(kinds)
    const rank = (row: (typeof model.entities)[number]) => order.indexOf((row.after ?? row.before)?.kind ?? '')
    return [...model.entities].sort((a, b) => rank(a) - rank(b))
  }, [model])
  const columns = useMemo(() => {
    const versions = model.entities.flatMap(row => [row.before, row.after]).filter(entity => entity !== undefined)
    const tables = [...new Set(versions.flatMap(entity => Object.keys(access(entity))))].sort()
    const accessColumns = tables.map(
      (name): DataTableColumn<Entity> => ({id: `table-${name}`, label: name, value: entity => access(entity)[name] ?? ''}),
    )
    return [surface, ...accessColumns, operations]
  }, [model])

  if (!rows.length) return <EmptyDomain>No bot surfaces reach the store.</EmptyDomain>
  return (
    <ContentView>
      <DataTable {...table} label="Bot surfaces" noun="surfaces" columns={columns} rows={rows} />
    </ContentView>
  )
}
