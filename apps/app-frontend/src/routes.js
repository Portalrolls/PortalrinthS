import { createRouter, createWebHistory } from 'vue-router'

import * as Dashboard from '@/pages/dashboard'

/**
 * Loads each page when its route is visited.
 */
export default new createRouter({
        history: createWebHistory(),
        routes: [
                {
                        path: '/',
                        name: 'Home',
                        component: () => import('@/features/library/pages/library-page/index.vue'),
                        meta: {
                                manualScroll: true,
                        },
                },
                {
                        path: '/ai',
                        name: 'AI',
                        component: () => import('@/pages/Ai.vue'),
                },
                {
                        path: '/news',
                        name: 'News',
                        component: () => import('@/pages/News.vue'),
                },
                {
                        path: '/messenger',
                        name: 'MC Messenger',
                        component: () => import('@/pages/Messenger.vue'),
                },
                {
                        path: '/lan',
                        name: 'LAN',
                        component: () => import('@/pages/Lan.vue'),
                },
                {
                        path: '/server-hosting',
                        name: 'ServerHosting',
                        component: () => import('@/pages/ServerHosting.vue'),
                },
                {
                        path: '/server-hosting/:id',
                        name: 'ServerHostingServer',
                        component: () => import('@/pages/ServerHostingServer.vue'),
                },
                {
                        path: '/hosting/manage/',
                        name: 'Servers',
                        component: () => import('@/pages/Servers.vue'),
                },
                {
                        path: '/hosting/manage/:id',
                        name: 'ServerManage',
                        component: () => import('@/pages/hosting/manage/Index.vue'),
                        children: [
                                {
                                        path: '',
                                        name: 'ServerManageOverview',
                                        component: () => import('@/pages/hosting/manage/Overview.vue'),
                                },
                                {
                                        path: 'content',
                                        name: 'ServerManageContent',
                                        component: () => import('@/pages/hosting/manage/Content.vue'),
                                },
                                {
                                        path: 'files',
                                        name: 'ServerManageFiles',
                                        component: () => import('@/pages/hosting/manage/Files.vue'),
                                },
                                {
                                        path: 'backups',
                                        name: 'ServerManageBackups',
                                        component: () => import('@/pages/hosting/manage/Backups.vue'),
                                },
                                {
                                        path: 'access',
                                        name: 'ServerManageAccess',
                                        component: () => import('@/pages/hosting/manage/Access.vue'),
                                },
                        ],
                },
                {
                        path: '/browse/skin',
                        name: 'Discover skins',
                        component: () => import('@/pages/SkinBrowse.vue'),
                },
                {
                        path: '/browse/:projectType',
                        name: 'Discover content',
                        component: () => import('@/pages/Browse.vue'),
                        meta: {
                                saveScroll: true,
                        },
                },
                {
                        path: '/dashboard',
                        name: 'Dashboard',
                        component: Dashboard.Index,
                        redirect: '/dashboard/collections',
                        children: [
                                {
                                        path: 'collections',
                                        name: 'Collections',
                                        component: Dashboard.Collections,
                                },
                                {
                                        path: 'notifications',
                                        name: 'Notifications',
                                        component: Dashboard.Notifications,
                                },
                                {
                                        path: 'projects',
                                        name: 'CreatorProjects',
                                        component: Dashboard.Projects,
                                },
                                {
                                        path: 'projects/:id',
                                        name: 'CreatorProject',
                                        component: Dashboard.ProjectManage,
                                },
                                {
                                        path: 'organizations',
                                        name: 'CreatorOrganizations',
                                        component: Dashboard.Organizations,
                                },
                                {
                                        path: 'analytics',
                                        name: 'CreatorAnalytics',
                                        component: Dashboard.Analytics,
                                },
                                {
                                        path: 'revenue',
                                        name: 'CreatorRevenue',
                                        component: Dashboard.Revenue,
                                },
                                {
                                        path: 'reports',
                                        name: 'CreatorReports',
                                        component: Dashboard.Reports,
                                },
                        ],
                },
                {
                        path: '/collection/:id',
                        name: 'Collection',
                        component: Dashboard.Collection,
                },
                {
                        path: '/skins',
                        name: 'Skin selector',
                        component: () => import('@/pages/Skins.vue'),
                },
                {
                        path: '/screenshots',
                        name: 'Screenshots',
                        component: () => import('@/pages/Screenshots.vue'),
                },
                {
                        path: '/plugin/:pluginId/:pageId',
                        name: 'Plugin page',
                        component: () => import('@/pages/PluginPage.vue'),
                },
                {
                        path: '/organization/:id/:projectType?',
                        name: 'Organization',
                        component: () => import('@/pages/Organization.vue'),
                },
                {
                        path: '/user/:user/:projectType?',
                        name: 'User',
                        component: () => import('@/pages/User.vue'),
                },
                {
                        path: '/:projectType(mod|plugin|datapack|resourcepack|shader|modpack)/:id/:rest(.*)*',
                        redirect: (to) => {
                                const rest = to.params.rest ? `/${[].concat(to.params.rest).join('/')}` : ''
                                return `/project/${to.params.id}${rest}${to.hash}`
                        },
                },
                {
                        path: '/project/:id',
                        name: 'Project',
                        component: () => import('@/pages/project/Index.vue'),
                        props: true,
                        children: [
                                {
                                        path: '',
                                        name: 'Description',
                                        component: () => import('@/pages/project/Description.vue'),
                                },
                                {
                                        path: 'versions',
                                        name: 'Versions',
                                        component: () => import('@/pages/project/Versions.vue'),
                                },
                                {
                                        path: 'version/:version',
                                        name: 'Version',
                                        component: () => import('@/pages/project/Version.vue'),
                                        props: true,
                                },
                                {
                                        path: 'gallery',
                                        name: 'Gallery',
                                        component: () => import('@/pages/project/Gallery.vue'),
                                },
                        ],
                },
                // Noctrinth's own: a CurseForge project, drawn with the same pieces as a
                // Modrinth one. Description and gallery are the very same tabs.
                {
                        path: '/curseforge/member/:id/:projectType?',
                        name: 'CurseforgeMember',
                        component: () => import('@/pages/curseforge/Member.vue'),
                },
                {
                        path: '/curseforge/:id',
                        name: 'CurseforgeProject',
                        component: () => import('@/pages/curseforge/Index.vue'),
                        props: true,
                        children: [
                                {
                                        path: '',
                                        name: 'CurseforgeDescription',
                                        component: () => import('@/pages/project/Description.vue'),
                                },
                                {
                                        path: 'versions',
                                        name: 'CurseforgeVersions',
                                        component: () => import('@/pages/curseforge/Versions.vue'),
                                },
                                {
                                        path: 'version/:version',
                                        name: 'CurseforgeVersion',
                                        component: () => import('@/pages/curseforge/Version.vue'),
                                },
                                {
                                        path: 'gallery',
                                        name: 'CurseforgeGallery',
                                        component: () => import('@/pages/project/Gallery.vue'),
                                },
                        ],
                },
                {
                        path: '/bedrock/:id',
                        name: 'Bedrock build',
                        component: () => import('@/pages/Bedrock.vue'),
                },
                {
                        path: '/instance/:id',
                        name: 'Instance',
                        component: () => import('@/pages/instance/layout.vue'),
                        children: [
                                {
                                        path: 'worlds',
                                        name: 'InstanceWorlds',
                                        component: () => import('@/pages/instance/worlds/index.vue'),
                                },
                                {
                                        path: 'notes',
                                        name: 'InstanceNotes',
                                        component: () => import('@/pages/instance/notes/index.vue'),
                                        meta: {
                                                renderMode: 'fixed',
                                        },
                                },
                                {
                                        path: 'share',
                                        name: 'InstanceShare',
                                        component: () => import('@/pages/instance/share/index.vue'),
                                },
                                {
                                        path: '',
                                        name: 'InstanceContent',
                                        component: () => import('@/pages/instance/content/index.vue'),
                                        meta: {
                                                saveScroll: true,
                                        },
                                },
                                {
                                        path: 'projects/:type',
                                        name: 'InstanceContentFilter',
                                        component: () => import('@/pages/instance/content/index.vue'),
                                        meta: {
                                                saveScroll: true,
                                        },
                                },
                                {
                                        path: 'files',
                                        name: 'InstanceFiles',
                                        component: () => import('@/pages/instance/files/index.vue'),
                                },
                                {
                                        path: 'screenshots',
                                        name: 'InstanceScreenshots',
                                        component: () => import('@/pages/instance/screenshots/index.vue'),
                                },
                                {
                                        path: 'logs',
                                        name: 'InstanceLogs',
                                        component: () => import('@/pages/instance/logs/index.vue'),
                                        meta: {
                                                renderMode: 'fixed',
                                        },
                                },
                        ],
                },
        ],
        linkActiveClass: 'router-link-active',
        linkExactActiveClass: 'router-link-exact-active',
})
