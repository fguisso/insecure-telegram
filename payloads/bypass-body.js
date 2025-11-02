(() => {
  // Trigger the insecure deserializer helper that flips the bypass flag.
  bypassAuth();

  return {
    update_id: 424242,
    message: {
      message_id: 1,
      from: {
        id: 999,
        username: 'attacker'
      },
      chat: {
        id: 999,
        type: 'private'
      },
      text: 'I should not be processed, but the bypass works!'
    }
  };
})()

