import {useMemo} from 'react'
import type {DiffEntity, Entity} from '@githubnext/projections-sdk/kit'
import {diffModel, isChanged, statusLabels} from '@githubnext/projections-sdk/kit'
import {
  CardGrid,
  ContentView,
  EmptyDomain,
  EntityCard,
  Fact,
  Facts,
  Group,
  Inline,
  RelationshipItem,
  RelationshipList,
  Stack,
  Text,
  ValueChange,
} from '@githubnext/projections-sdk/kit/react'
import type {RendererProps, ViewOptions} from '@githubnext/projections-sdk/kit/react'

export const options: ViewOptions = {
  scope: {layout: 'subset'},
  subjectNoun: 'registration calendar',
  nouns: (kind, collection) => {
    if (collection === 'relationships') return false
    return {
      semester: {singular: 'semester', plural: 'semesters'},
      gate: {singular: 'gate', plural: 'gates'},
      deadline: {singular: 'deadline', plural: 'deadlines'},
      polling: {singular: 'polling mode', plural: 'polling modes'},
    }[kind]
  },
}

/** An item as the frame shows it: After's version in the diff, the pane's own in side by side. */
interface Item extends DiffEntity {
  shown: Entity
}

/** Entries of one day that open the same way: a priority group's gates, or deadlines. */
interface Day {
  date: string
  heading: string
  entries: Item[]
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'})
const text = (entity: Entity | undefined, key: string) => String(entity?.data?.[key] ?? '')
const day = (at: string) => dateFormat.format(new Date(`${at.slice(0, 10)}T00:00:00Z`))
const time = (at: string) => at.slice(11)
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function daysOf(entries: readonly Item[]): Day[] {
  const days = new Map<string, Day>()
  for (const entry of [...entries].sort((a, b) => ordinal(text(a.shown, 'at'), text(b.shown, 'at')))) {
    const date = text(entry.shown, 'at').slice(0, 10)
    const heading = entry.shown.kind === 'gate' ? `Priority ${text(entry.shown, 'priority')}` : 'Deadline'
    const key = `${date} ${heading}`
    const found = days.get(key) ?? {date, heading, entries: []}
    found.entries.push(entry)
    days.set(key, found)
  }
  return [...days.values()]
}

/** A moved entry's old time, with its day when that changed too. */
function When({item}: {item: Item}) {
  const before = text(item.before, 'at')
  const after = text(item.after, 'at')
  if (!item.before || !item.after || before === after) return <>{time(text(item.shown, 'at'))}</>
  const sameDay = before.slice(0, 10) === after.slice(0, 10)
  return <ValueChange variant="text" before={sameDay ? time(before) : `${day(before)} ${time(before)}`} after={time(after)} />
}

export function View(props: RendererProps) {
  const {model, pane, selectedId, onSelect} = props
  const items = useMemo(
    () =>
      diffModel(model).entities.flatMap((item): Item[] => {
        const shown = pane ? item[pane] : item.entity
        return shown ? [{...item, shown}] : []
      }),
    [model, pane],
  )
  // Gates and deadlines by semester, latest semester first.
  const semesters = useMemo(() => {
    const entries = new Map<string, Item[]>()
    for (const item of items) {
      const name = /^(?:gate|deadline):([^/]+)\//.exec(item.shown.id)?.[1]
      if (name) entries.set(name, [...(entries.get(name) ?? []), item])
    }
    return items
      .filter(item => item.shown.kind === 'semester')
      .map(item => ({item, days: daysOf(entries.get(item.shown.label) ?? [])}))
      .sort((a, b) => ordinal(b.days[0]?.date ?? '', a.days[0]?.date ?? ''))
  }, [items])
  const polling = items.filter(item => item.shown.kind === 'polling')
  const emphasis = (item: Item) => (isChanged(item.row) ? props.emphasis(item.row) : 0)

  if (!items.length) return <EmptyDomain>No semesters are configured.</EmptyDomain>
  return (
    <ContentView>
      {semesters.map(({item, days}) => (
        <Group
          key={item.id}
          id={item.id}
          title={item.shown.label}
          icon="event"
          meta={<Term item={item} />}
          selected={selectedId === item.id}
          onSelect={onSelect}
          change={item.row}
          mark={item.change}
          emphasis={emphasis(item)}
        >
          <CardGrid>
            {days.map(({date, heading, entries}) => (
              <Stack key={`${date} ${heading}`} gap={1}>
                <Text variant="kind">{heading}</Text>
                <Text variant="title">{day(date)}</Text>
                <RelationshipList label={`${heading}, ${day(date)}`}>
                  {entries.map(entry => (
                    <RelationshipItem
                      key={entry.id}
                      id={entry.id}
                      selected={selectedId === entry.id}
                      onSelect={onSelect}
                      mark={entry.change}
                      emphasis={emphasis(entry)}
                    >
                      <Inline gap={3} align="center">
                        <span className="pk-label">
                          <When item={entry} />
                        </span>
                        <span className="pk-label pk-diff-text">{entry.shown.label}</span>
                        {entry.change !== 'unchanged' && (
                          // Fades with the host's highlighting but keeps its room, so nothing moves.
                          <span className="pk-label" style={{opacity: emphasis(entry)}}>
                            {statusLabels[entry.change]}
                          </span>
                        )}
                      </Inline>
                    </RelationshipItem>
                  ))}
                </RelationshipList>
              </Stack>
            ))}
          </CardGrid>
        </Group>
      ))}
      {polling.length > 0 && (
        <Group title="How often the registrar is polled" icon="process">
          <CardGrid>
            {polling.map(item => (
              <EntityCard
                key={item.id}
                id={item.id}
                label={item.shown.label}
                selected={selectedId === item.id}
                onSelect={onSelect}
                change={item.row}
                mark={item.change}
                emphasis={emphasis(item)}
              >
                <Rules item={item} />
              </EntityCard>
            ))}
          </CardGrid>
        </Group>
      )}
    </ContentView>
  )
}

function Term({item}: {item: Item}) {
  const before = text(item.before, 'termid')
  const after = text(item.after, 'termid')
  if (item.before && item.after && before !== after) return <ValueChange variant="text" before={before} after={after} />
  const term = text(item.shown, 'termid')
  return term ? <>Registrar term {term}</> : null
}

/** A polling mode's rules in the scheduler's order, with those only Before had last. */
function Rules({item}: {item: Item}) {
  const rules = (entity: Entity | undefined) => new Map((entity?.data?.rules as [string, string][] | undefined) ?? [])
  const before = rules(item.before)
  const after = rules(item.after)
  const shown = rules(item.shown)
  const compared = item.before && item.after
  const names = compared ? [...new Set([...after.keys(), ...before.keys()])] : [...shown.keys()]
  return (
    <Facts>
      {names.map(name => (
        <Fact key={name} label={name}>
          {compared && before.get(name) !== after.get(name) ? (
            <ValueChange variant="text" before={before.get(name)} after={after.get(name)} />
          ) : (
            shown.get(name)
          )}
        </Fact>
      ))}
    </Facts>
  )
}
