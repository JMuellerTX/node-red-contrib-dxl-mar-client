'use strict'

var should = require('should')
var marSearchModule = require('../nodes/dxl-mar-search')

function createMockRed (clientNode) {
  var types = {}
  return {
    nodes: {
      registerType: function (name, ctor) {
        types[name] = ctor
      },
      createNode: function (node, config) {
        var listeners = {}
        node.id = config.id || 'mar-node-1'
        node.errors = []
        node.sent = []
        node.on = function (event, fn) {
          listeners[event] = listeners[event] || []
          listeners[event].push(fn)
        }
        node.emit = function (event) {
          var args = Array.prototype.slice.call(arguments, 1)
          var list = listeners[event] || []
          list.forEach(function (fn) {
            fn.apply(node, args)
          })
        }
        node.status = function () {}
        node.error = function (err, msg) {
          node.errors.push({error: err, msg: msg})
        }
        node.send = function (msg) {
          node.sent.push(msg)
        }
      },
      getNode: function () {
        return clientNode
      }
    },
    getType: function (name) {
      return types[name]
    }
  }
}

function createMockClient (connected, asyncHandler) {
  return {
    connected: connected,
    dxlClient: {
      asyncRequest: asyncHandler || function () {
        throw new Error('unexpected asyncRequest')
      }
    },
    registerUserNode: function () {},
    unregisterUserNode: function (node, done) {
      if (done) {
        done()
      }
    }
  }
}

describe('dxl-mar-search node (offline)', function () {
  it('handles pollInterval < 5 without throwing', function () {
    var client = createMockClient(true)
    var RED = createMockRed(client)
    marSearchModule(RED)
    var Ctor = RED.getType('dxl-mar-search')
    var node = new Ctor({client: 'c1', pollInterval: 1})
    node.errors.length.should.equal(1)
    node.errors[0].error.should.match(/Poll interval/)
  })

  it('rejects disconnected client and missing searchId', function () {
    var client = createMockClient(false)
    var RED = createMockRed(client)
    marSearchModule(RED)
    var Ctor = RED.getType('dxl-mar-search')
    var node = new Ctor({client: 'c1'})
    var msg = {projections: [{name: 'Processes', outputs: ['name']}]}
    node.emit('input', msg)
    node.errors.length.should.equal(1)
    node.errors[0].error.should.match(/not connected/)

    client.connected = true
    var badCont = {searchNodeId: node.id, offset: 0, resultCount: 1}
    node.emit('input', badCont)
    node.errors.length.should.equal(2)
    node.errors[1].error.should.match(/searchId/)
  })

  it('sends message with hasMoreItems=false when offset >= resultCount', function () {
    var client = createMockClient(true)
    var RED = createMockRed(client)
    marSearchModule(RED)
    var Ctor = RED.getType('dxl-mar-search')
    var node = new Ctor({client: 'c1'})
    var msg = {
      searchNodeId: node.id,
      searchId: 'search-1',
      offset: 5,
      resultCount: 5
    }
    node.emit('input', msg)
    node.sent.length.should.equal(1)
    node.sent[0].hasMoreItems.should.be.false()
    should(node.sent[0].searchId).be.undefined()
    should(node.sent[0].searchNodeId).be.undefined()
  })

  it('stops paging on empty page and handles missing items array', function () {
    var client = createMockClient(true, function (req, cb) {
      cb(null, {payload: Buffer.from(JSON.stringify({code: 200, body: {items: []}}))})
    })
    var RED = createMockRed(client)
    marSearchModule(RED)
    var Ctor = RED.getType('dxl-mar-search')
    var node = new Ctor({client: 'c1'})
    node.emit('input', {
      searchNodeId: node.id,
      searchId: 'search-1',
      offset: 0,
      resultCount: 10
    })
    node.sent.length.should.equal(1)
    node.sent[0].hasMoreItems.should.be.false()
    node.sent[0].payload.should.eql([])
  })

  it('suppresses late async results after close', function () {
    var pendingCb = null
    var client = createMockClient(true, function (req, cb) {
      pendingCb = cb
    })
    var RED = createMockRed(client)
    marSearchModule(RED)
    var Ctor = RED.getType('dxl-mar-search')
    var node = new Ctor({client: 'c1'})
    node.emit('input', {
      searchNodeId: node.id,
      searchId: 'search-1',
      offset: 0,
      resultCount: 10
    })
    node.emit('close', function () {})
    pendingCb(null, {payload: Buffer.from(JSON.stringify({code: 200, body: {items: [{id: 1}]}}))})
    node.sent.length.should.equal(0)
    node.errors.length.should.equal(0)
  })
})
