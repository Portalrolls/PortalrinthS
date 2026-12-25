<template>
        <Card>
                <PortalrinthTranslatableDescription :description="project.body">
                        <template v-if="openGraph" #actions>
                                <Button size="md" type="base" @click="(event) => openGraph(event)">
                                        <ListTreeIcon aria-hidden="true" />
                                        {{ formatMessage(messages.dependencyGraph) }}
                                </Button>
                        </template>
                </PortalrinthTranslatableDescription>
        </Card>
</template>

<script setup>
import { ListTreeIcon } from '@modrinth/assets'
import { Button, Card, defineMessages, useVIntl } from '@modrinth/ui'
import { inject } from 'vue'

import PortalrinthTranslatableDescription from '@/components/ui/PortalrinthTranslatableDescription.vue'
import { dependencyGraphOpenerKey } from '@/features/projects/graph-opener'

defineProps({
        project: {
                type: Object,
                default: () => {},
        },
})

const { formatMessage } = useVIntl()

const messages = defineMessages({
        dependencyGraph: { id: 'app.dependency-graph.title', defaultMessage: 'Dependency graph' },
})

/** Provided by the project page hosting this tab; absent elsewhere. */
const openGraph = inject(dependencyGraphOpenerKey, null)
</script>

<script>
export default {
        name: 'Description',
}
</script>
