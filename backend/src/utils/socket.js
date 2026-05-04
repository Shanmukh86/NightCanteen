let ioInstance = null;

function setIo(io) {
  ioInstance = io;
}

function getIo() {
  if (!ioInstance) {
    throw new Error("Socket.io not initialized");
  }
  return ioInstance;
}

function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) {
    return;
  }
  ioInstance.to(`user:${userId}`).emit(event, payload);
}

function emitToCanteen(canteenId, event, payload) {
  if (!ioInstance || !canteenId) {
    return;
  }
  ioInstance.to(`canteen:${canteenId}`).emit(event, payload);
}

module.exports = { setIo, getIo, emitToUser, emitToCanteen };
