import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { urlToClashProxy } from '../../functions/utils/url-to-clash.js';
import { generateBuiltinClashConfig } from '../../functions/modules/subscription/builtin-clash-generator.js';

/**
 * vmess 的「TCP + HTTP 伪装」在分享链接里写作 net=tcp、type=http。
 * 伪装类型存在 type 字段，不在 net 字段。旧实现只看 net，导致:
 *   - proxy.network 不输出（默认 tcp）
 *   - http-opts 整段丢失
 * 订阅里变成「裸 vmess over tcp+tls」，服务端按 HTTP 伪装握手校验，直接握手失败。
 * 这类节点在 v2rayN 正常、转成 Clash 后全部超时/502，是高频报障。
 */

function buildVmessLink(config) {
    return `vmess://${btoa(JSON.stringify({ v: '2', aid: '0', scy: 'auto', ...config }))}`;
}

describe('vmess tcp + http 伪装转换', () => {
    it('net=tcp & type=http 应输出 network: http 与 http-opts', () => {
        const link = buildVmessLink({
            ps: 'TCP-HTTP-OBFS',
            add: 'obfs.example.com',
            port: '38468',
            id: '9859c17c-e73d-48fe-8e6c-46451951960e',
            net: 'tcp',
            type: 'http',
            path: '/',
            host: '',
            tls: 'tls',
            sni: '',
        });

        const proxy = urlToClashProxy(link);

        expect(proxy).toMatchObject({
            type: 'vmess',
            server: 'obfs.example.com',
            port: 38468,
            tls: true,
            network: 'http',
        });
        expect(proxy['http-opts']).toEqual({
            method: 'GET',
            path: ['/'],
            headers: { Host: ['obfs.example.com'] },
        });
    });

    it('http-opts.path 必须是数组，Host 必须是数组（mihomo 格式要求）', () => {
        const proxy = urlToClashProxy(
            buildVmessLink({
                ps: 'PATH-ARRAY',
                add: 'obfs.example.com',
                port: '443',
                id: '9859c17c-e73d-48fe-8e6c-46451951960e',
                net: 'tcp',
                type: 'http',
                path: '/ws?ed=2048',
                tls: 'tls',
            })
        );

        expect(Array.isArray(proxy['http-opts'].path)).toBe(true);
        expect(proxy['http-opts'].path).toEqual(['/ws?ed=2048']);
        expect(Array.isArray(proxy['http-opts'].headers.Host)).toBe(true);
    });

    it('显式 host 优先于服务器地址', () => {
        const proxy = urlToClashProxy(
            buildVmessLink({
                ps: 'CUSTOM-HOST',
                add: '203.0.113.9',
                port: '443',
                id: '9859c17c-e73d-48fe-8e6c-46451951960e',
                net: 'tcp',
                type: 'http',
                path: '/',
                host: 'cdn.example.com',
                tls: 'tls',
            })
        );

        expect(proxy['http-opts'].headers.Host).toEqual(['cdn.example.com']);
    });

    it('net=tcp & type=none 不应注入 http-opts（避免误伤普通 TCP 节点）', () => {
        const proxy = urlToClashProxy(
            buildVmessLink({
                ps: 'PLAIN-TCP',
                add: 'plain.example.com',
                port: '443',
                id: '9859c17c-e73d-48fe-8e6c-46451951960e',
                net: 'tcp',
                type: 'none',
                tls: 'tls',
            })
        );

        expect(proxy.network).toBeUndefined();
        expect(proxy['http-opts']).toBeUndefined();
    });

    it('ws 等其它传输方式不受影响', () => {
        const proxy = urlToClashProxy(
            buildVmessLink({
                ps: 'WS',
                add: 'ws.example.com',
                port: '443',
                id: '9859c17c-e73d-48fe-8e6c-46451951960e',
                net: 'ws',
                path: '/ray',
                host: 'ws.example.com',
                tls: 'tls',
            })
        );

        expect(proxy.network).toBe('ws');
        expect(proxy['ws-opts']).toMatchObject({ path: '/ray' });
        expect(proxy['http-opts']).toBeUndefined();
    });

    it('内置订阅生成链路应产出完整可用的 http-opts', () => {
        const link = buildVmessLink({
            ps: 'BUILTIN-OBFS',
            add: 'obfs.example.com',
            port: '38468',
            id: '9859c17c-e73d-48fe-8e6c-46451951960e',
            net: 'tcp',
            type: 'http',
            path: '/',
            tls: 'tls',
        });

        const parsed = yaml.load(generateBuiltinClashConfig(link, { isMeta: true }));
        const proxy = parsed.proxies[0];

        expect(proxy.network).toBe('http');
        expect(proxy['http-opts'].path).toEqual(['/']);
        expect(proxy['http-opts'].headers.Host).toEqual(['obfs.example.com']);
    });
});
